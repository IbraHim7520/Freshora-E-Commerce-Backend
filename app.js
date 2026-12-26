import express from "express";
import "dotenv/config";
import cookieParser from "cookie-parser";
import cors from "cors";
import fileUpload from "express-fileupload";
import envConfig from "./Src/Configs/envConfig.js";
import authRouter from "./Src/Modules/Auth/auth.route.js";
import categoryRouter from "./Src/Modules/Category/category.route.js";
import productRouter from "./Src/Modules/Products/product.route.js";
import cartRouter from "./Src/Modules/Cart/cart.router.js";
import orderRouter from "./Src/Modules/Orders/order.route.js";
import userRouter from "./Src/Modules/User/users.route.js";

const app = express();

const allowedOrigins = [
  envConfig.FRONT_END_URL,
  "http://localhost:5173",
].filter(Boolean);

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error("Not allowed by CORS"));
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "DELETE", "PATCH"],
    allowedHeaders: ["Content-Type", "Authorization"],
  })
);

app.use(express.json({ limit: "1mb" }));
app.use(
  fileUpload({
    useTempFiles: true,
    tempFileDir: "./temp-files",
    limits: {
      fileSize: 5 * 1024 * 1024,
      files: 5,
    },
    abortOnLimit: true,
    safeFileNames: true,
  })
);
app.use(cookieParser());

app.use("/api/v1/auth", authRouter);
app.use("/api/v1/category", categoryRouter);
app.use("/api/v1/product", productRouter);
app.use("/api/v1/carts", cartRouter);
app.use("/api/v1/orders", orderRouter);
app.use("/api/v1/users", userRouter);

app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: "Route not found",
    data: null,
  });
});

app.use((err, req, res, next) => {
  console.error("Unhandled error:", err);
  const status = err.message === "Not allowed by CORS" ? 403 : 500;
  res.status(status).json({
    success: false,
    message: err.message === "Not allowed by CORS" ? err.message : "Internal server error",
    data: null,
  });
});

export default app;