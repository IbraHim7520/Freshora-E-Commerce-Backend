import { getCollections } from "../../Configs/dbCollections.js";
import envConfig from "../../Configs/envConfig.js";
import { Router } from "express";
import { checkAuth } from "../../Utils/checkAuth.js";
import { UserRole } from "../../Utils/UserRole.js";
import { ObjectId } from "mongodb";

const categoryRouter = Router();

const VALID_STATUSES = ["ACTIVE", "INACTIVE"];

const isValidText = (value, maxLength) =>
  typeof value === "string" &&
  value.trim().length > 0 &&
  value.trim().length <= maxLength;

const sendResponse = (res, status, success, message, data = null) =>
  res.status(status).json({ success, message, data });

const handleServerError = (res, error) => {
  if (envConfig.NODE_ENV === "development") {
    console.error(error);
  }

  return sendResponse(res, 500, false, "Internal server error");
};

categoryRouter.post("/create", checkAuth(UserRole.ADMIN), async (req, res) => {
  try {
    const { name, slug, status = "ACTIVE", description = "" } = req.body ?? {};

    if (!isValidText(name, 100)) {
      return sendResponse(
        res,
        400,
        false,
        "Category name is required and must be under 100 characters"
      );
    }

    if (!isValidText(slug, 120)) {
      return sendResponse(res, 400, false, "Valid category slug is required");
    }

    if (typeof description !== "string" || description.length > 500) {
      return sendResponse(
        res,
        400,
        false,
        "Description must be under 500 characters"
      );
    }

    const normalizedName = name.trim();
    const normalizedSlug = slug.trim().toLowerCase();
    const normalizedStatus =
      typeof status === "string" ? status.trim().toUpperCase() : "";

    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(normalizedSlug)) {
      return sendResponse(
        res,
        400,
        false,
        "Slug can only contain lowercase letters, numbers and hyphens"
      );
    }

    if (!VALID_STATUSES.includes(normalizedStatus)) {
      return sendResponse(res, 400, false, "Invalid category status");
    }

    const { categoryCollection } = getCollections();

    const existingCategory = await categoryCollection.findOne(
      {
        $or: [
          { slug: normalizedSlug },
          { name: { $regex: `^${normalizedName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, $options: "i" } },
        ],
      },
      { projection: { _id: 1, slug: 1 } }
    );

    if (existingCategory) {
      return sendResponse(
        res,
        409,
        false,
        existingCategory.slug === normalizedSlug
          ? "Category slug already exists"
          : "Category name already exists"
      );
    }

    const now = new Date();
    const newCategoryData = {
      name: normalizedName,
      slug: normalizedSlug,
      status: normalizedStatus,
      description: description.trim(),
      createdAt: now,
      updatedAt: now,
    };

    const createResult = await categoryCollection.insertOne(newCategoryData);

    return sendResponse(res, 201, true, "Category created successfully", {
      id: createResult.insertedId,
      ...newCategoryData,
    });
  } catch (error) {
    if (error.code === 11000) {
      return sendResponse(res, 409, false, "Category slug already exists");
    }

    return handleServerError(res, error);
  }
});

categoryRouter.delete("/:categoryId", checkAuth(UserRole.ADMIN), async (req, res) => {
  try {
    const { categoryId } = req.params;

    if (!ObjectId.isValid(categoryId)) {
      return sendResponse(res, 400, false, "Invalid category ID");
    }

    const { categoryCollection, productCollection } = getCollections();
    const objectCategoryId = new ObjectId(categoryId);

    const assignedProduct = await productCollection.findOne(
      {
        $or: [{ category: categoryId }, { category: objectCategoryId }],
      },
      { projection: { _id: 1 } }
    );

    if (assignedProduct) {
      return sendResponse(
        res,
        409,
        false,
        "Cannot delete category because products are assigned to it"
      );
    }

    const deleteResult = await categoryCollection.deleteOne({
      _id: objectCategoryId,
    });

    if (deleteResult.deletedCount === 0) {
      return sendResponse(res, 404, false, "Category not found");
    }

    return sendResponse(res, 200, true, "Category deleted successfully");
  } catch (error) {
    return handleServerError(res, error);
  }
});

categoryRouter.patch("/update/:catId", checkAuth(UserRole.ADMIN), async (req, res) => {
  try {
    const { catId } = req.params;
    const { status, name, description } = req.body ?? {};

    if (!ObjectId.isValid(catId)) {
      return sendResponse(res, 400, false, "Invalid category ID");
    }

    const updateFields = { updatedAt: new Date() };

    if (status !== undefined) {
      const normalizedStatus =
        typeof status === "string" ? status.trim().toUpperCase() : "";

      if (!VALID_STATUSES.includes(normalizedStatus)) {
        return sendResponse(res, 400, false, "Status must be ACTIVE or INACTIVE");
      }

      updateFields.status = normalizedStatus;
    }

    if (name !== undefined) {
      if (!isValidText(name, 100)) {
        return sendResponse(
          res,
          400,
          false,
          "Category name must be between 1 and 100 characters"
        );
      }

      updateFields.name = name.trim();
    }

    if (description !== undefined) {
      if (typeof description !== "string" || description.length > 500) {
        return sendResponse(
          res,
          400,
          false,
          "Description must be under 500 characters"
        );
      }

      updateFields.description = description.trim();
    }

    if (Object.keys(updateFields).length === 1) {
      return sendResponse(res, 400, false, "No valid fields provided to update");
    }

    const { categoryCollection } = getCollections();
    const objectCategoryId = new ObjectId(catId);

    const updateResult = await categoryCollection.updateOne(
      { _id: objectCategoryId },
      { $set: updateFields }
    );

    if (updateResult.matchedCount === 0) {
      return sendResponse(res, 404, false, "Category not found");
    }

    const updatedCategory = await categoryCollection.findOne({
      _id: objectCategoryId,
    });

    return sendResponse(
      res,
      200,
      true,
      "Category updated successfully",
      updatedCategory
    );
  } catch (error) {
    return handleServerError(res, error);
  }
});

categoryRouter.get("/categories", async (req, res) => {
  try {
    const { categoryCollection } = getCollections();
    const requestedStatus =
      typeof req.query.status === "string"
        ? req.query.status.trim().toUpperCase()
        : "";

    const filter =
      requestedStatus === "ALL"
        ? {}
        : VALID_STATUSES.includes(requestedStatus)
          ? { status: requestedStatus }
          : { status: "ACTIVE" };

    const allCategories = await categoryCollection
      .find(filter)
      .sort({ name: 1 })
      .toArray();

    return sendResponse(
      res,
      200,
      true,
      "Categories fetched successfully",
      allCategories
    );
  } catch (error) {
    return handleServerError(res, error);
  }
});

export default categoryRouter;