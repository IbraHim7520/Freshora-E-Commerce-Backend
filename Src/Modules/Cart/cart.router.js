import { Router } from "express";
import { ObjectId } from "mongodb";
import { getCollections } from "../../Configs/dbCollections.js";
import { checkAuth } from "../../Utils/checkAuth.js";
import { UserRole } from "../../Utils/UserRole.js";

const cartRouter = Router();

const sendResponse = (res, status, success, message, data = null) =>
  res.status(status).json({ success, message, data });

cartRouter.post("/add", checkAuth(UserRole.USER), async (req, res) => {
  try {
    const userId = req.user?.userId;
    const { productId, totalQuantity } = req.body ?? {};

    if (!userId || !ObjectId.isValid(userId)) {
      return sendResponse(res, 401, false, "Unauthorized Access!");
    }

    const quantity = Number(totalQuantity);

    if (
      !productId ||
      !ObjectId.isValid(productId) ||
      !Number.isInteger(quantity) ||
      quantity <= 0
    ) {
      return sendResponse(res, 400, false, "Invalid or missing fields!");
    }

    const { cartCollection, productCollection } = getCollections();
    const productObjectId = new ObjectId(productId);

    const product = await productCollection.findOne(
      { _id: productObjectId },
      { projection: { price: 1, stock: 1 } }
    );

    if (!product) {
      return sendResponse(res, 404, false, "Product not found!");
    }

    const unitPrice = Number(product.price);
    if (!Number.isFinite(unitPrice) || unitPrice < 0) {
      return sendResponse(res, 400, false, "Invalid product price!");
    }

    const now = new Date();
    const existingItem = await cartCollection.findOne({
      userId,
      productId: productObjectId,
    });

    if (existingItem) {
      const nextQuantity = existingItem.totalQuantity + quantity;

      if (typeof product.stock === "number" && nextQuantity > product.stock) {
        return sendResponse(res, 400, false, "Requested quantity exceeds stock!");
      }

      await cartCollection.updateOne(
        { _id: existingItem._id, userId },
        {
          $set: {
            totalQuantity: nextQuantity,
            unitPrice,
            totalPrice: unitPrice * nextQuantity,
            updatedAt: now,
          },
        }
      );

      return sendResponse(res, 200, true, "Cart item updated successfully!", {
        _id: existingItem._id,
        productId: productObjectId,
        totalQuantity: nextQuantity,
        unitPrice,
        totalPrice: unitPrice * nextQuantity,
      });
    }

    if (typeof product.stock === "number" && quantity > product.stock) {
      return sendResponse(res, 400, false, "Requested quantity exceeds stock!");
    }

    const newCartData = {
      userId,
      productId: productObjectId,
      totalQuantity: quantity,
      unitPrice,
      totalPrice: unitPrice * quantity,
      createdAt: now,
      updatedAt: now,
    };

    const result = await cartCollection.insertOne(newCartData);

    return sendResponse(res, 201, true, "Product added to cart successfully!", {
      _id: result.insertedId,
      ...newCartData,
    });
  } catch (error) {
    console.error("Add to cart error:", error);
    return sendResponse(res, 500, false, "Internal Server Error!");
  }
});

cartRouter.get("/my-cart", checkAuth(UserRole.USER), async (req, res) => {
  try {
    const userId = req.user?.userId;

    if (!userId || !ObjectId.isValid(userId)) {
      return sendResponse(res, 401, false, "Unauthorized Access!");
    }

    const { cartCollection, productCollection } = getCollections();

    const cartData = await cartCollection
      .find({ userId })
      .sort({ createdAt: -1 })
      .toArray();

    if (cartData.length === 0) {
      return sendResponse(res, 200, true, "Cart data fetched successfully!", []);
    }

    const productIds = [
      ...new Set(
        cartData
          .map((item) =>
            ObjectId.isValid(item.productId) ? new ObjectId(item.productId) : null
          )
          .filter(Boolean)
      ),
    ];

    const products = await productCollection
      .find(
        { _id: { $in: productIds } },
        { projection: { name: 1, images: 1, price: 1, stock: 1 } }
      )
      .toArray();

    const productMap = new Map(
      products.map((product) => [product._id.toString(), product])
    );

    const updatedCartData = cartData.map((element) => {
      const productData = productMap.get(String(element.productId));
      const currentPrice =
        typeof productData?.price === "number"
          ? productData.price
          : element.unitPrice;

      return {
        ...element,
        name: productData?.name || "Product Not Found",
        image: productData?.images?.[0] || null,
        unitPrice: currentPrice,
        totalPrice: currentPrice * element.totalQuantity,
        inStock: typeof productData?.stock === "number" ? productData.stock > 0 : true,
      };
    });

    return sendResponse(
      res,
      200,
      true,
      "Cart data fetched successfully!",
      updatedCartData
    );
  } catch (error) {
    console.error("Fetch cart error:", error);
    return sendResponse(res, 500, false, "Failed to fetch cart data!");
  }
});

cartRouter.patch("/:cartId", checkAuth(UserRole.USER), async (req, res) => {
  try {
    const userId = req.user?.userId;
    const { cartId } = req.params;
    const quantity = Number(req.body?.totalQuantity);

    if (!userId || !ObjectId.isValid(userId)) {
      return sendResponse(res, 401, false, "Unauthorized Access!");
    }

    if (!ObjectId.isValid(cartId)) {
      return sendResponse(res, 400, false, "Invalid Cart ID!");
    }

    if (!Number.isInteger(quantity) || quantity <= 0) {
      return sendResponse(res, 400, false, "Quantity must be a positive integer!");
    }

    const { cartCollection, productCollection } = getCollections();
    const cartObjectId = new ObjectId(cartId);

    const cartItem = await cartCollection.findOne({
      _id: cartObjectId,
      userId,
    });

    if (!cartItem) {
      return sendResponse(res, 404, false, "Cart item not found!");
    }

    const product = await productCollection.findOne(
      { _id: new ObjectId(cartItem.productId) },
      { projection: { price: 1, stock: 1 } }
    );

    if (!product) {
      return sendResponse(res, 404, false, "Product not found!");
    }

    if (typeof product.stock === "number" && quantity > product.stock) {
      return sendResponse(res, 400, false, "Requested quantity exceeds stock!");
    }

    const unitPrice = Number(product.price);
    const totalPrice = unitPrice * quantity;

    await cartCollection.updateOne(
      { _id: cartObjectId, userId },
      {
        $set: {
          totalQuantity: quantity,
          unitPrice,
          totalPrice,
          updatedAt: new Date(),
        },
      }
    );

    return sendResponse(res, 200, true, "Cart item updated successfully!", {
      _id: cartObjectId,
      totalQuantity: quantity,
      unitPrice,
      totalPrice,
    });
  } catch (error) {
    console.error("Update cart error:", error);
    return sendResponse(res, 500, false, "Failed to update cart item!");
  }
});

cartRouter.delete("/:cartId", checkAuth(UserRole.USER), async (req, res) => {
  try {
    const userId = req.user?.userId;
    const { cartId } = req.params;

    if (!userId || !ObjectId.isValid(userId)) {
      return sendResponse(res, 401, false, "Unauthorized Access!");
    }

    if (!ObjectId.isValid(cartId)) {
      return sendResponse(res, 400, false, "Invalid Cart ID!");
    }

    const { cartCollection } = getCollections();

    const result = await cartCollection.deleteOne({
      _id: new ObjectId(cartId),
      userId,
    });

    if (result.deletedCount === 0) {
      return sendResponse(res, 404, false, "Cart item not found!");
    }

    return sendResponse(res, 200, true, "Cart item deleted successfully!", {
      deletedCount: result.deletedCount,
    });
  } catch (error) {
    console.error("Delete cart error:", error);
    return sendResponse(res, 500, false, "Failed to delete cart item!");
  }
});

export default cartRouter;