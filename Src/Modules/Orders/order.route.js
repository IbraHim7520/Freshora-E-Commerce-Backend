import { Router } from "express";
import { ObjectId } from "mongodb";
import { getCollections } from "../../Configs/dbCollections.js";
import { checkAuth } from "../../Utils/checkAuth.js";
import { OrderStatus, UserRole } from "../../Utils/UserRole.js";

const orderRouter = Router();

const VALID_STATUSES = [
  "Pending",
  "Processing",
  "Shipped",
  "Delivered",
  "Cancelled",
];

const sendResponse = (res, status, success, message, data = null, extra = {}) =>
  res.status(status).json({ success, message, data, ...extra });

const isNonEmptyString = (value, maxLength = 200) =>
  typeof value === "string" &&
  value.trim().length > 0 &&
  value.trim().length <= maxLength;

orderRouter.post("/create", checkAuth(UserRole.USER), async (req, res) => {
  try {
    const userId = req.user?.userId;

    if (!userId || !ObjectId.isValid(userId)) {
      return sendResponse(res, 401, false, "Unauthorized Access!");
    }

    const {
      customerName,
      phone,
      address,
      area,
      city,
      postalCode,
      deliveryNote,
    } = req.body ?? {};

    if (
      !isNonEmptyString(customerName, 120) ||
      !isNonEmptyString(phone, 30) ||
      !isNonEmptyString(address, 250) ||
      !isNonEmptyString(area, 120) ||
      !isNonEmptyString(city, 120)
    ) {
      return sendResponse(
        res,
        400,
        false,
        "Please provide all required delivery information!"
      );
    }

    const { orderCollection, cartCollection, productCollection } =
      getCollections();

    const cartData = await cartCollection.find({ userId }).toArray();

    if (cartData.length === 0) {
      return sendResponse(res, 400, false, "Your cart is empty!");
    }

    const productIds = [
      ...new Set(
        cartData
          .map((item) =>
            ObjectId.isValid(item.productId)
              ? new ObjectId(item.productId)
              : null
          )
          .filter(Boolean)
      ),
    ];

    if (productIds.length !== cartData.length) {
      return sendResponse(res, 400, false, "Invalid product ID in cart!");
    }

    const products = await productCollection
      .find({ _id: { $in: productIds } })
      .toArray();

    const productMap = new Map(
      products.map((product) => [product._id.toString(), product])
    );

    const orderItems = [];

    for (const item of cartData) {
      const product = productMap.get(String(item.productId));
      if (!product) {
        return sendResponse(
          res,
          404,
          false,
          "One or more products are no longer available!"
        );
      }

      const quantity = Number(item.totalQuantity);
      const regularPrice = Number(product.regularPrice ?? product.price);
      const discount = Number(product.discount || 0);
      const unitPrice = regularPrice - (regularPrice * discount) / 100;

      if (
        !Number.isInteger(quantity) ||
        quantity <= 0 ||
        !Number.isFinite(unitPrice) ||
        unitPrice < 0
      ) {
        return sendResponse(
          res,
          400,
          false,
          `Invalid product price or quantity: ${product.name}`
        );
      }

      if (typeof product.stock === "number" && product.stock < quantity) {
        return sendResponse(
          res,
          409,
          false,
          `Insufficient stock for ${product.name}`
        );
      }

      orderItems.push({
        productId: product._id,
        name: product.name,
        image: product.images?.[0] || null,
        quantity,
        unitPrice,
        totalPrice: unitPrice * quantity,
      });
    }

    for (const item of orderItems) {
      const stockResult = await productCollection.updateOne(
        {
          _id: item.productId,
          $or: [
            { stock: { $gte: item.quantity } },
            { stock: { $exists: false } },
          ],
        },
        { $inc: { stock: -item.quantity } }
      );

      if (stockResult.matchedCount === 0) {
        return sendResponse(
          res,
          409,
          false,
          `Stock changed while placing order for ${item.name}`
        );
      }
    }

    const subtotal = orderItems.reduce(
      (total, item) => total + item.totalPrice,
      0
    );
    const deliveryFee = 70;
    const totalAmount = subtotal + deliveryFee;
    const now = new Date();

    const newOrder = {
      userId,
      customerName: customerName.trim(),
      phone: phone.trim(),
      deliveryAddress: {
        address: address.trim(),
        area: area.trim(),
        city: city.trim(),
        postalCode: typeof postalCode === "string" ? postalCode.trim() : "",
        deliveryNote:
          typeof deliveryNote === "string" ? deliveryNote.trim() : "",
      },
      items: orderItems,
      totalItems: orderItems.reduce((total, item) => total + item.quantity, 0),
      subtotal,
      deliveryFee,
      totalAmount,
      paymentMethod: "COD",
      paymentStatus: "Pending",
      orderStatus: OrderStatus.PENDING,
      createdAt: now,
      updatedAt: now,
    };

    const result = await orderCollection.insertOne(newOrder);
    await cartCollection.deleteMany({ userId });

    return sendResponse(res, 201, true, "Order placed successfully!", {
      orderId: result.insertedId,
      ...newOrder,
    });
  } catch (error) {
    console.error("Create Order Error:", error);
    return sendResponse(res, 500, false, "Failed to create order!");
  }
});

orderRouter.get("/my-orders", checkAuth(UserRole.USER), async (req, res) => {
  try {
    const userId = req.user?.userId;

    if (!userId || !ObjectId.isValid(userId)) {
      return sendResponse(res, 401, false, "Invalid User!");
    }

    const { orderCollection } = getCollections();
    const orderData = await orderCollection
      .find({ userId })
      .sort({ createdAt: -1 })
      .toArray();

    return sendResponse(res, 200, true, "Orders Fetched Successfully!", orderData);
  } catch (error) {
    console.error("Get My Orders Error:", error);
    return sendResponse(res, 500, false, "Internal Server Error!");
  }
});

orderRouter.delete(
  "/delete-order/:orderId",
  checkAuth(UserRole.USER),
  async (req, res) => {
    try {
      const { orderId } = req.params;
      const userId = req.user?.userId;

      if (!userId || !ObjectId.isValid(userId)) {
        return sendResponse(res, 401, false, "Unauthorized Access!");
      }

      if (!ObjectId.isValid(orderId)) {
        return sendResponse(res, 400, false, "Invalid Order ID!");
      }

      const { orderCollection } = getCollections();
      const orderObjectId = new ObjectId(orderId);

      const orderData = await orderCollection.findOne({
        _id: orderObjectId,
        userId,
      });

      if (!orderData) {
        return sendResponse(res, 404, false, "Order not found!");
      }

      if (
        orderData.orderStatus !== OrderStatus.PENDING &&
        orderData.orderStatus !== OrderStatus.CANCELLED
      ) {
        return sendResponse(
          res,
          400,
          false,
          "You cannot delete this order!"
        );
      }

      const deletedData = await orderCollection.deleteOne({
        _id: orderObjectId,
        userId,
      });

      if (deletedData.deletedCount === 0) {
        return sendResponse(res, 400, false, "Failed to delete order!");
      }

      return sendResponse(res, 200, true, "Order deleted successfully!", {
        deletedCount: deletedData.deletedCount,
      });
    } catch (error) {
      console.error("Delete User Order Error:", error);
      return sendResponse(res, 500, false, "Failed to delete order!");
    }
  }
);

orderRouter.get("/all-orders", checkAuth(UserRole.ADMIN), async (req, res) => {
  try {
    const { orderCollection } = getCollections();
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.max(1, Math.min(100, parseInt(req.query.limit, 10) || 10));
    const skip = (page - 1) * limit;

    const statusFilter =
      typeof req.query.status === "string" &&
      VALID_STATUSES.includes(req.query.status.trim())
        ? { orderStatus: req.query.status.trim() }
        : {};

    const totalOrders = await orderCollection.countDocuments(statusFilter);
    const ordersData = await orderCollection
      .find(statusFilter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .toArray();

    return sendResponse(
      res,
      200,
      true,
      "All orders fetched successfully",
      ordersData,
      {
        pagination: {
          totalOrders,
          currentPage: page,
          totalPages: Math.ceil(totalOrders / limit),
          limit,
        },
      }
    );
  } catch (error) {
    console.error("Get All Orders Error:", error);
    return sendResponse(res, 500, false, "Failed to fetch orders");
  }
});

orderRouter.patch(
  "/update-status/:id",
  checkAuth(UserRole.ADMIN),
  async (req, res) => {
    try {
      const { id } = req.params;
      const { orderStatus } = req.body ?? {};

      if (!ObjectId.isValid(id)) {
        return sendResponse(res, 400, false, "Invalid order ID");
      }

      if (!VALID_STATUSES.includes(orderStatus)) {
        return sendResponse(res, 400, false, "Invalid order status");
      }

      const { orderCollection } = getCollections();
      const orderObjectId = new ObjectId(id);

      const result = await orderCollection.updateOne(
        { _id: orderObjectId },
        {
          $set: {
            orderStatus,
            paymentStatus: orderStatus === "Delivered" ? "Paid" : "Pending",
            updatedAt: new Date(),
          },
        }
      );

      if (result.matchedCount === 0) {
        return sendResponse(res, 404, false, "Order not found");
      }

      return sendResponse(res, 200, true, "Order status updated successfully", {
        orderId: id,
        orderStatus,
        paymentStatus: orderStatus === "Delivered" ? "Paid" : "Pending",
      });
    } catch (error) {
      console.error("Update Order Status Error:", error);
      return sendResponse(res, 500, false, "Failed to update order status");
    }
  }
);

orderRouter.delete(
  "/delete-order/:id",
  checkAuth(UserRole.ADMIN),
  async (req, res) => {
    try {
      const { id } = req.params;

      if (!ObjectId.isValid(id)) {
        return sendResponse(res, 400, false, "Invalid order ID");
      }

      const { orderCollection } = getCollections();
      const orderObjectId = new ObjectId(id);

      const order = await orderCollection.findOne({ _id: orderObjectId });
      if (!order) {
        return sendResponse(res, 404, false, "Order not found");
      }

      if (order.orderStatus === "Processing" || order.orderStatus === "Shipped") {
        return sendResponse(
          res,
          403,
          false,
          `Cannot delete an order with ${order.orderStatus} status`
        );
      }

      await orderCollection.deleteOne({ _id: orderObjectId });

      return sendResponse(res, 200, true, "Order deleted successfully");
    } catch (error) {
      console.error("Delete Order Error:", error);
      return sendResponse(res, 500, false, "Failed to delete order");
    }
  }
);

export default orderRouter;