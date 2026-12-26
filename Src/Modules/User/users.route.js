import { Router } from "express";
import { ObjectId } from "mongodb";
import { checkAuth } from "../../Utils/checkAuth.js";
import { OrderStatus, UserRole } from "../../Utils/UserRole.js";
import { getCollections } from "../../Configs/dbCollections.js";

const userRouter = Router();

const sendResponse = (res, status, success, message, data = null, extra = {}) =>
  res.status(status).json({ success, message, data, ...extra });

userRouter.get("/all", checkAuth(UserRole.ADMIN), async (req, res) => {
  try {
    const { userCollection } = getCollections();
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.max(1, Math.min(100, parseInt(req.query.limit, 10) || 10));
    const skip = (page - 1) * limit;

    const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
    const filter = search
      ? {
          $or: [
            { username: { $regex: search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" } },
            { email: { $regex: search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" } },
          ],
        }
      : {};

    const totalUsers = await userCollection.countDocuments(filter);

    const allUsers = await userCollection
      .find(filter, {
        projection: {
          password: 0,
          tokenVersion: 0,
        },
      })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .toArray();

    return sendResponse(
      res,
      200,
      true,
      "All users fetched successfully",
      allUsers,
      {
        pagination: {
          totalUsers,
          currentPage: page,
          totalPages: Math.ceil(totalUsers / limit),
          limit,
        },
      }
    );
  } catch (error) {
    console.error("Get all users error:", error);
    return sendResponse(res, 500, false, "Failed to fetch users");
  }
});

userRouter.patch("/:userId/role", checkAuth(UserRole.ADMIN), async (req, res) => {
  try {
    const { userId } = req.params;
    const { role } = req.body ?? {};
    const { userCollection } = getCollections();

    if (!ObjectId.isValid(userId)) {
      return sendResponse(res, 400, false, "Invalid user ID");
    }

    if (!Object.values(UserRole).includes(role)) {
      return sendResponse(res, 400, false, "Invalid role");
    }

    if (req.user?.userId === userId && role !== UserRole.ADMIN) {
      return sendResponse(
        res,
        400,
        false,
        "You cannot remove your own admin role"
      );
    }

    const result = await userCollection.updateOne(
      { _id: new ObjectId(userId) },
      {
        $set: { role, updatedAt: new Date() },
        $inc: { tokenVersion: 1 },
      }
    );

    if (result.matchedCount === 0) {
      return sendResponse(res, 404, false, "User not found");
    }

    return sendResponse(res, 200, true, "User role updated successfully", {
      userId,
      role,
    });
  } catch (error) {
    console.error("Update user role error:", error);
    return sendResponse(res, 500, false, "Failed to update user role");
  }
});

userRouter.delete("/:userId", checkAuth(UserRole.ADMIN), async (req, res) => {
  try {
    const { userId } = req.params;
    const { userCollection } = getCollections();

    if (!ObjectId.isValid(userId)) {
      return sendResponse(res, 400, false, "Invalid user ID");
    }

    if (req.user?.userId === userId) {
      return sendResponse(
        res,
        400,
        false,
        "You cannot delete your own account"
      );
    }

    const result = await userCollection.deleteOne({
      _id: new ObjectId(userId),
    });

    if (result.deletedCount === 0) {
      return sendResponse(res, 404, false, "User not found");
    }

    return sendResponse(res, 200, true, "User deleted successfully");
  } catch (error) {
    console.error("Delete user error:", error);
    return sendResponse(res, 500, false, "Failed to delete user");
  }
});

userRouter.get("/analytics", checkAuth(UserRole.ADMIN), async (req, res) => {
  try {
    const { orderCollection, userCollection, productCollection } =
      getCollections();

    const now = new Date();
    const startOfToday = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate()
    );
    const startOfTomorrow = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() + 1
    );

    const [stats] = await orderCollection
      .aggregate([
        {
          $facet: {
            overall: [
              {
                $group: {
                  _id: null,
                  totalOrders: { $sum: 1 },
                  pendingOrders: {
                    $sum: {
                      $cond: [{ $eq: ["$orderStatus", OrderStatus.PENDING] }, 1, 0],
                    },
                  },
                  processingOrders: {
                    $sum: {
                      $cond: [{ $eq: ["$orderStatus", OrderStatus.PROCESSING] }, 1, 0],
                    },
                  },
                  shippedOrders: {
                    $sum: {
                      $cond: [{ $eq: ["$orderStatus", OrderStatus.SHIPPED] }, 1, 0],
                    },
                  },
                  deliveredOrders: {
                    $sum: {
                      $cond: [{ $eq: ["$orderStatus", OrderStatus.DELIVERED] }, 1, 0],
                    },
                  },
                  cancelledOrders: {
                    $sum: {
                      $cond: [{ $eq: ["$orderStatus", OrderStatus.CANCELLED] }, 1, 0],
                    },
                  },
                  totalRevenue: {
                    $sum: {
                      $cond: [
                        { $eq: ["$orderStatus", OrderStatus.DELIVERED] },
                        { $ifNull: ["$totalAmount", 0] },
                        0,
                      ],
                    },
                  },
                  pendingAmount: {
                    $sum: {
                      $cond: [
                        {
                          $in: [
                            "$orderStatus",
                            [
                              OrderStatus.PENDING,
                              OrderStatus.PROCESSING,
                              OrderStatus.SHIPPED,
                            ],
                          ],
                        },
                        { $ifNull: ["$totalAmount", 0] },
                        0,
                      ],
                    },
                  },
                  collectedAmount: {
                    $sum: {
                      $cond: [
                        { $eq: ["$paymentStatus", "Paid"] },
                        { $ifNull: ["$totalAmount", 0] },
                        0,
                      ],
                    },
                  },
                  unpaidAmount: {
                    $sum: {
                      $cond: [
                        { $eq: ["$paymentStatus", "Pending"] },
                        { $ifNull: ["$totalAmount", 0] },
                        0,
                      ],
                    },
                  },
                },
              },
            ],
            today: [
              {
                $match: {
                  createdAt: { $gte: startOfToday, $lt: startOfTomorrow },
                },
              },
              {
                $group: {
                  _id: null,
                  todayOrders: { $sum: 1 },
                  todayRevenue: {
                    $sum: {
                      $cond: [
                        { $eq: ["$orderStatus", OrderStatus.DELIVERED] },
                        { $ifNull: ["$totalAmount", 0] },
                        0,
                      ],
                    },
                  },
                },
              },
            ],
          },
        },
      ])
      .toArray();

    const [totalUsers, totalProducts] = await Promise.all([
      userCollection.countDocuments(),
      productCollection.countDocuments(),
    ]);

    const overall = stats?.overall?.[0] ?? {
      totalOrders: 0,
      pendingOrders: 0,
      processingOrders: 0,
      shippedOrders: 0,
      deliveredOrders: 0,
      cancelledOrders: 0,
      totalRevenue: 0,
      pendingAmount: 0,
      collectedAmount: 0,
      unpaidAmount: 0,
    };

    const today = stats?.today?.[0] ?? {
      todayOrders: 0,
      todayRevenue: 0,
    };

    const runningOrders = overall.processingOrders + overall.shippedOrders;
    const activeOrders = overall.pendingOrders + runningOrders;
    const averageOrderValue = overall.deliveredOrders
      ? overall.totalRevenue / overall.deliveredOrders
      : 0;
    const deliverySuccessRate = overall.totalOrders
      ? (overall.deliveredOrders / overall.totalOrders) * 100
      : 0;

    return sendResponse(res, 200, true, "Order analytics fetched successfully", {
      totalUsers,
      totalProducts,
      totalOrders: overall.totalOrders,
      pendingOrders: overall.pendingOrders,
      processingOrders: overall.processingOrders,
      shippedOrders: overall.shippedOrders,
      runningOrders,
      activeOrders,
      deliveredOrders: overall.deliveredOrders,
      cancelledOrders: overall.cancelledOrders,
      totalRevenue: overall.totalRevenue,
      pendingAmount: overall.pendingAmount,
      collectedAmount: overall.collectedAmount,
      unpaidAmount: overall.unpaidAmount,
      averageOrderValue,
      deliverySuccessRate,
      todayOrders: today.todayOrders,
      todayRevenue: today.todayRevenue,
    });
  } catch (error) {
    console.error("Order Analytics Error:", error);
    return sendResponse(res, 500, false, "Failed to fetch order analytics");
  }
});

export default userRouter;