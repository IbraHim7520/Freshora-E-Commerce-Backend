import { Router } from "express";
import { ObjectId } from "mongodb";
import cloudinary from "../../Configs/cloudinaryConfig.js";
import { getCollections } from "../../Configs/dbCollections.js";
import { checkAuth } from "../../Utils/checkAuth.js";
import { UserRole } from "../../Utils/UserRole.js";

const productRouter = Router();

const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const categoryLookupStages = [
  {
    $addFields: {
      categoryObjectId: {
        $cond: {
          if: { $eq: [{ $type: "$category" }, "objectId"] },
          then: "$category",
          else: {
            $cond: {
              if: {
                $and: [
                  { $eq: [{ $type: "$category" }, "string"] },
                  { $regexMatch: { input: "$category", regex: /^[0-9a-fA-F]{24}$/ } },
                ],
              },
              then: { $toObjectId: "$category" },
              else: null,
            },
          },
        },
      },
    },
  },
  {
    $lookup: {
      from: "categories",
      localField: "categoryObjectId",
      foreignField: "_id",
      as: "categoryDetails",
    },
  },
  {
    $unwind: {
      path: "$categoryDetails",
      preserveNullAndEmptyArrays: true,
    },
  },
  {
    $addFields: {
      categoryName: "$categoryDetails.name",
    },
  },
  {
    $project: {
      categoryDetails: 0,
      categoryObjectId: 0,
    },
  },
];

productRouter.post("/create", checkAuth(UserRole.ADMIN), async (req, res) => {
  const uploadedImages = [];

  try {
    const {
      productName,
      productSKU,
      productCategory,
      productDescription,
      productRegularPrice,
      productDiscount,
      productStock,
      productUnit,
      productWeight,
      productFeatured,
      productStatus,
      productExpiryDate,
      productExpirable,
      productTags,
    } = req.body ?? {};

    const { productCollection, categoryCollection } = getCollections();
    const receivedFiles = req.files?.productImages;
    const files = receivedFiles
      ? Array.isArray(receivedFiles)
        ? receivedFiles
        : [receivedFiles]
      : [];

    if (!productName || !productCategory || !productDescription) {
      return res.status(400).json({
        success: false,
        message: "Product name, category and description are required",
      });
    }

    if (!ObjectId.isValid(productCategory)) {
      return res.status(400).json({
        success: false,
        message: "Invalid category ID",
      });
    }

    const categoryObjectId = new ObjectId(productCategory);
    const category = await categoryCollection.findOne(
      { _id: categoryObjectId },
      { projection: { _id: 1 } }
    );

    if (!category) {
      return res.status(400).json({
        success: false,
        message: "Category not found",
      });
    }

    if (files.length === 0) {
      return res.status(400).json({
        success: false,
        message: "At least one product image is required",
      });
    }

    if (files.length > 5) {
      return res.status(400).json({
        success: false,
        message: "Maximum 5 images are allowed",
      });
    }

    for (const file of files) {
      if (!ALLOWED_IMAGE_TYPES.includes(file.mimetype)) {
        return res.status(400).json({
          success: false,
          message: "Only JPG, PNG and WEBP images are allowed",
        });
      }

      if (file.size > MAX_IMAGE_BYTES) {
        return res.status(400).json({
          success: false,
          message: "Each image must be under 5 MB",
        });
      }
    }

    for (const file of files) {
      const result = await cloudinary.uploader.upload(file.tempFilePath, {
        folder: "freshora/products",
        resource_type: "image",
        format: "webp",
      });

      uploadedImages.push({
        url: result.secure_url,
        publicId: result.public_id,
      });
    }

    const tags = productTags
      ? (Array.isArray(productTags) ? productTags : [productTags])
          .flatMap((tag) => String(tag).split(","))
          .map((tag) => tag.trim())
          .filter(Boolean)
      : [];

    const now = new Date();
    const newProduct = {
      name: productName.trim(),
      sku: productSKU?.trim() || "",
      category: categoryObjectId,
      description: productDescription.trim(),
      regularPrice: Number(productRegularPrice) || 0,
      discount: Number(productDiscount) || 0,
      stock: Number(productStock) || 0,
      unit: productUnit || "unit",
      weight: productWeight ? Number(productWeight) : 0,
      featured: productFeatured === "true" || productFeatured === true,
      status: productStatus || "in-stock",
      expirable: productExpirable === "true" || productExpirable === true,
      expiryDate: productExpiryDate || null,
      tags,
      images: uploadedImages,
      createdAt: now,
      updatedAt: now,
    };

    const insertResult = await productCollection.insertOne(newProduct);

    if (insertResult.acknowledged) {
      return res.status(201).json({
        success: true,
        message: "Product created successfully",
        data: { _id: insertResult.insertedId, ...newProduct },
      });
    }

    return res.status(400).json({
      success: false,
      message: "Product not created",
    });
  } catch (error) {
    console.error("Create product error:", error);

    await Promise.allSettled(
      uploadedImages.map((image) => cloudinary.uploader.destroy(image.publicId))
    );

    return res.status(500).json({
      success: false,
      message: "Failed to create product",
    });
  }
});

productRouter.delete(
  "/delete-product/:productID",
  checkAuth(UserRole.ADMIN),
  async (req, res) => {
    try {
      const { productID } = req.params;

      if (!ObjectId.isValid(productID)) {
        return res.status(400).json({
          success: false,
          message: "Invalid Product ID",
        });
      }

      const { productCollection } = getCollections();
      const deletedProduct = await productCollection.findOneAndDelete({
        _id: new ObjectId(productID),
      });

      if (!deletedProduct) {
        return res.status(404).json({
          success: false,
          message: "Product not found",
        });
      }

      const publicIds = (deletedProduct.images || [])
        .map((img) => img?.publicId)
        .filter(Boolean);

      if (publicIds.length > 0) {
        await Promise.allSettled(
          publicIds.map((id) => cloudinary.uploader.destroy(id))
        );
      }

      return res.status(200).json({
        success: true,
        message: "Product deleted successfully",
      });
    } catch (error) {
      console.error("Delete product error:", error);
      return res.status(500).json({
        success: false,
        message: "Failed to delete product",
      });
    }
  }
);

productRouter.patch(
  "/updatep/:productID",
  checkAuth(UserRole.ADMIN),
  async (req, res) => {
    try {
      const { productID } = req.params;
      const { productCollection } = getCollections();

      if (!ObjectId.isValid(productID)) {
        return res.status(400).json({
          success: false,
          message: "Invalid Product ID",
        });
      }

      const updateData = { ...(req.body ?? {}) };
      delete updateData._id;

      const numberFields = [
        "productRegularPrice",
        "productDiscount",
        "productStock",
        "productWeight",
        "regularPrice",
        "discount",
        "stock",
        "weight",
      ];

      for (const field of numberFields) {
        if (updateData[field] !== undefined) {
          const parsed = Number(updateData[field]);
          if (!Number.isFinite(parsed)) {
            return res.status(400).json({
              success: false,
              message: `Invalid number for ${field}`,
            });
          }
          updateData[field] = parsed;
        }
      }

      const booleanFields = [
        "productFeatured",
        "productExpirable",
        "featured",
        "expirable",
      ];

      for (const field of booleanFields) {
        if (updateData[field] !== undefined) {
          updateData[field] =
            updateData[field] === "true" || updateData[field] === true;
        }
      }

      if (typeof updateData.productTags === "string") {
        try {
          updateData.productTags = JSON.parse(updateData.productTags);
        } catch {
          updateData.productTags = updateData.productTags
            .split(",")
            .map((tag) => tag.trim())
            .filter(Boolean);
        }
      }

      if (
        updateData.category &&
        ObjectId.isValid(updateData.category)
      ) {
        updateData.category = new ObjectId(updateData.category);
      }

      updateData.updatedAt = new Date();

      const result = await productCollection.updateOne(
        { _id: new ObjectId(productID) },
        { $set: updateData }
      );

      if (result.matchedCount === 0) {
        return res.status(404).json({
          success: false,
          message: "Product not found",
        });
      }

      return res.status(200).json({
        success: true,
        message: "Product updated successfully",
      });
    } catch (error) {
      console.error("Update product error:", error);
      return res.status(500).json({
        success: false,
        message: "Failed to update product",
      });
    }
  }
);

productRouter.delete(
  "/delete/:reviewID",
  checkAuth(UserRole.USER, UserRole.ADMIN),
  async (req, res) => {
    try {
      const { reviewID } = req.params;
      const user = req.user;

      if (!ObjectId.isValid(reviewID)) {
        return res.status(400).json({
          success: false,
          message: "Invalid Review ID!",
          data: null,
        });
      }

      const { reviewCollection } = getCollections();
      const query = { _id: new ObjectId(reviewID) };

      if (user.role !== UserRole.ADMIN) {
        query.reviewerId = user.userId;
      }

      const deletedData = await reviewCollection.deleteOne(query);

      if (deletedData.deletedCount === 0) {
        return res.status(404).json({
          success: false,
          message: "Review not found or you are not allowed to delete it!",
          data: null,
        });
      }

      return res.status(200).json({
        success: true,
        message: "Review deleted successfully!",
        data: deletedData,
      });
    } catch (error) {
      console.error("Delete review error:", error);
      return res.status(500).json({
        success: false,
        message: "Failed to delete review!",
        data: null,
      });
    }
  }
);

productRouter.get("/reviews", checkAuth(UserRole.ADMIN), async (req, res) => {
  try {
    const { reviewCollection } = getCollections();

    const reviews = await reviewCollection
      .aggregate([
        {
          $addFields: {
            reviewerObjectId: {
              $cond: {
                if: {
                  $and: [
                    { $eq: [{ $type: "$reviewerId" }, "string"] },
                    { $regexMatch: { input: "$reviewerId", regex: /^[0-9a-fA-F]{24}$/ } },
                  ],
                },
                then: { $toObjectId: "$reviewerId" },
                else: null,
              },
            },
            productObjectId: {
              $cond: {
                if: {
                  $and: [
                    { $eq: [{ $type: "$productID" }, "string"] },
                    { $regexMatch: { input: "$productID", regex: /^[0-9a-fA-F]{24}$/ } },
                  ],
                },
                then: { $toObjectId: "$productID" },
                else: null,
              },
            },
          },
        },
        {
          $lookup: {
            from: "users",
            localField: "reviewerObjectId",
            foreignField: "_id",
            as: "user",
          },
        },
        { $unwind: { path: "$user", preserveNullAndEmptyArrays: true } },
        {
          $lookup: {
            from: "products",
            localField: "productObjectId",
            foreignField: "_id",
            as: "product",
          },
        },
        { $unwind: { path: "$product", preserveNullAndEmptyArrays: true } },
        {
          $addFields: {
            username: "$user.username",
            userImage: "$user.image",
            productName: "$product.name",
            productImage: { $arrayElemAt: ["$product.images.url", 0] },
          },
        },
        {
          $project: {
            user: 0,
            product: 0,
            reviewerObjectId: 0,
            productObjectId: 0,
          },
        },
        { $sort: { createdAt: -1, reviewDate: -1 } },
      ])
      .toArray();

    return res.status(200).json({
      success: true,
      message: "Reviews fetched successfully",
      data: reviews,
    });
  } catch (error) {
    console.error("Get Reviews Error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch reviews",
    });
  }
});

productRouter.delete("/reviews/:id", checkAuth(UserRole.ADMIN), async (req, res) => {
  try {
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid review ID",
      });
    }

    const { reviewCollection } = getCollections();
    const result = await reviewCollection.deleteOne({ _id: new ObjectId(id) });

    if (result.deletedCount === 0) {
      return res.status(404).json({
        success: false,
        message: "Review not found",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Review deleted successfully",
    });
  } catch (error) {
    console.error("Delete Review Error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to delete review",
    });
  }
});

productRouter.get("/get-all-products", async (req, res) => {
  try {
    const { productCollection } = getCollections();
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.max(1, Math.min(100, parseInt(req.query.limit, 10) || 15));
    const skip = (page - 1) * limit;

    const result = await productCollection
      .aggregate([
        { $sort: { createdAt: -1 } },
        {
          $facet: {
            products: [
              { $skip: skip },
              { $limit: limit },
              ...categoryLookupStages,
            ],
            totalCount: [{ $count: "count" }],
          },
        },
      ])
      .toArray();

    const products = result[0]?.products ?? [];
    const totalProducts = result[0]?.totalCount?.[0]?.count ?? 0;
    const totalPages = Math.ceil(totalProducts / limit);

    return res.status(200).json({
      success: true,
      message: "Products fetched successfully",
      data: products,
      pagination: {
        currentPage: page,
        limit,
        totalProducts,
        totalPages,
        hasNextPage: page < totalPages,
        hasPrevPage: page > 1,
      },
    });
  } catch (error) {
    console.error("Get all products error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch products",
    });
  }
});

productRouter.get("/featured-product", async (req, res) => {
  try {
    const { productCollection } = getCollections();

    const products = await productCollection
      .aggregate([
        { $match: { featured: true, status: "in-stock" } },
        ...categoryLookupStages,
        { $limit: 12 },
      ])
      .toArray();

    return res.status(200).json({
      success: true,
      message: "Featured products fetched successfully",
      data: products,
    });
  } catch (error) {
    console.error("Get featured products error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch featured products",
    });
  }
});

productRouter.get("/deals-product", async (req, res) => {
  try {
    const { productCollection } = getCollections();

    const products = await productCollection
      .aggregate([
        { $match: { discount: { $gt: 0 }, status: "in-stock" } },
        ...categoryLookupStages,
        { $limit: 12 },
      ])
      .toArray();

    return res.status(200).json({
      success: true,
      message: "Deals products fetched successfully",
      data: products,
    });
  } catch (error) {
    console.error("Get deals products error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch deals products",
    });
  }
});

productRouter.get("/details/:productID", async (req, res) => {
  try {
    const { productCollection } = getCollections();
    const { productID } = req.params;

    if (!ObjectId.isValid(productID)) {
      return res.status(400).json({
        success: false,
        message: "Invalid product ID",
      });
    }

    const products = await productCollection
      .aggregate([
        { $match: { _id: new ObjectId(productID) } },
        ...categoryLookupStages,
      ])
      .toArray();

    if (!products.length) {
      return res.status(404).json({
        success: false,
        message: "Product not found",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Product details fetched successfully",
      data: products[0],
    });
  } catch (error) {
    console.error("Get product details error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch product details",
    });
  }
});

productRouter.get("/all-products", async (req, res) => {
  try {
    const { productCollection } = getCollections();

    const allProducts = await productCollection
      .aggregate([...categoryLookupStages])
      .toArray();

    return res.status(200).json({
      success: true,
      message: "All products fetched successfully",
      data: allProducts,
    });
  } catch (error) {
    console.error("Get all products error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch products",
      data: [],
    });
  }
});

productRouter.get("/categoryProduct/:categoryId", async (req, res) => {
  try {
    const { productCollection } = getCollections();
    const { categoryId } = req.params;

    if (!ObjectId.isValid(categoryId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid category ID",
        data: [],
      });
    }

    const categoryObjectId = new ObjectId(categoryId);

    const allProducts = await productCollection
      .aggregate([
        {
          $match: {
            $or: [{ category: categoryObjectId }, { category: categoryId }],
          },
        },
        ...categoryLookupStages,
      ])
      .toArray();

    return res.status(200).json({
      success: true,
      message: "Category products fetched successfully",
      data: allProducts,
    });
  } catch (error) {
    console.error("Get category products error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch category products",
      data: [],
    });
  }
});

productRouter.get("/search", async (req, res) => {
  try {
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    const { productCollection } = getCollections();

    if (!q) {
      return res.status(200).json({
        success: true,
        data: [],
      });
    }

    const safeRegex = new RegExp(escapeRegex(q), "i");

    const searchResult = await productCollection
      .find({
        $or: [{ name: safeRegex }, { tags: safeRegex }],
      })
      .project({ _id: 1, name: 1, images: 1, regularPrice: 1, discount: 1 })
      .limit(10)
      .toArray();

    return res.status(200).json({
      success: true,
      data: searchResult,
    });
  } catch (error) {
    console.error("Search error:", error);
    return res.status(500).json({
      success: false,
      message: "Product search failed",
    });
  }
});

productRouter.get("/reviews/:productID", async (req, res) => {
  try {
    const pId = req.params.productID;

    if (!pId || !ObjectId.isValid(pId)) {
      return res.status(400).json({
        success: false,
        message: "Valid Product ID is Required!",
        data: null,
      });
    }

    const { reviewCollection, userCollection } = getCollections();
    const reviews = await reviewCollection
      .find({ productID: pId })
      .sort({ reviewDate: -1 })
      .toArray();

    const reviewerIds = [
      ...new Set(
        reviews
          .map((r) =>
            ObjectId.isValid(r.reviewerId) ? new ObjectId(r.reviewerId) : null
          )
          .filter(Boolean)
      ),
    ];

    const users =
      reviewerIds.length > 0
        ? await userCollection
            .find({ _id: { $in: reviewerIds } }, { projection: { username: 1 } })
            .toArray()
        : [];

    const userMap = new Map(users.map((u) => [u._id.toString(), u.username]));

    const reviewsWithUser = reviews.map((review) => ({
      ...review,
      userName: userMap.get(String(review.reviewerId)) || "Customer",
    }));

    return res.status(200).json({
      success: true,
      message: "Reviews Fetched Successfully!",
      data: reviewsWithUser,
    });
  } catch (error) {
    console.error("Get product reviews error:", error);
    return res.status(500).json({
      success: false,
      message: "Internal Server Error!",
      data: null,
    });
  }
});

productRouter.post("/create-review", checkAuth(UserRole.USER), async (req, res) => {
  try {
    const { productID, rating, comment } = req.body ?? {};
    const userId = req.user?.userId;

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized Access!",
        data: null,
      });
    }

    const numericRating = Number(rating);

    if (
      !productID ||
      !ObjectId.isValid(productID) ||
      !Number.isFinite(numericRating) ||
      numericRating < 1 ||
      numericRating > 5 ||
      typeof comment !== "string" ||
      !comment.trim()
    ) {
      return res.status(400).json({
        success: false,
        message: "Valid productID, rating (1-5), and comment are required!",
        data: null,
      });
    }

    const { reviewCollection } = getCollections();

    const newReviewData = {
      productID,
      rating: numericRating,
      comment: comment.trim(),
      reviewDate: new Date(),
      reviewerId: userId,
    };

    const result = await reviewCollection.insertOne(newReviewData);

    return res.status(201).json({
      success: true,
      message: "Review Posted Successfully!",
      data: {
        _id: result.insertedId,
        ...newReviewData,
      },
    });
  } catch (error) {
    console.error("Create review error:", error);
    return res.status(500).json({
      success: false,
      message: "Internal Server Error!",
      data: null,
    });
  }
});

productRouter.get("/my-reviews", checkAuth(UserRole.USER), async (req, res) => {
  try {
    const userID = req.user?.userId;
    const { reviewCollection } = getCollections();

    const reviewData = await reviewCollection
      .find({ reviewerId: userID })
      .sort({ reviewDate: -1 })
      .toArray();

    return res.status(200).json({
      success: true,
      message: "Review fetched successfully.",
      data: reviewData,
    });
  } catch (error) {
    console.error("Get my reviews error:", error);
    return res.status(500).json({
      success: false,
      message: "Internal Server Error!",
      data: null,
    });
  }
});

export default productRouter;