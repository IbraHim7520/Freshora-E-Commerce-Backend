import { Router } from "express";
import { ObjectId } from "mongodb";
import jwt from "jsonwebtoken";
import envConfig from "../../Configs/envConfig.js";
import { getCollections } from "../../Configs/dbCollections.js";
import bycriptUtils from "../../Utils/bycrypt.js";
import tokenUtils from "../../Utils/token.js";
import { checkAuth } from "../../Utils/checkAuth.js";
import { UserRole } from "../../Utils/UserRole.js";

const authRouter = Router();

const COOKIE_NAME = "token";
const TOKEN_MAX_AGE = 7 * 24 * 60 * 60 * 1000;
const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_BYTES = 72;
const IS_PROD = envConfig.NODE_ENV === "production";

const cookieOptions = {
  httpOnly: true,
  secure: IS_PROD,
  sameSite: IS_PROD ? "none" : "lax",
  path: "/",
};

const setAuthCookie = (res, token, rememberMe = true) => {
  res.cookie(COOKIE_NAME, token, {
    ...cookieOptions,
    ...(rememberMe ? { maxAge: TOKEN_MAX_AGE } : {}),
  });
};

const clearAuthCookie = (res) => {
  res.clearCookie(COOKIE_NAME, cookieOptions);
};

const isValidEmail = (email) =>
  typeof email === "string" &&
  email.length <= 254 &&
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

const isValidPassword = (password) =>
  typeof password === "string" &&
  password.length >= MIN_PASSWORD_LENGTH &&
  Buffer.byteLength(password, "utf8") <= MAX_PASSWORD_BYTES;

const sendResponse = (res, status, success, message, data = null) =>
  res.status(status).json({ success, message, data });

const serializeUser = (user) => ({
  id: user._id,
  username: user.username,
  email: user.email,
  role: user.role,
  ...(user.createdAt ? { createdAt: user.createdAt } : {}),
});

authRouter.post("/register", async (req, res) => {
  try {
    const { username, email, password } = req.body ?? {};

    if (
      typeof username !== "string" ||
      typeof email !== "string" ||
      !isValidPassword(password)
    ) {
      return sendResponse(
        res,
        400,
        false,
        "Please provide valid registration information"
      );
    }

    const normalizedUsername = username.trim();
    const normalizedEmail = email.trim().toLowerCase();

    if (normalizedUsername.length < 2 || normalizedUsername.length > 50) {
      return sendResponse(
        res,
        400,
        false,
        "Username must be between 2 and 50 characters"
      );
    }

    if (!isValidEmail(normalizedEmail)) {
      return sendResponse(res, 400, false, "Please provide a valid email address");
    }

    const { userCollection } = getCollections();

    const existingUser = await userCollection.findOne(
      { email: normalizedEmail },
      { projection: { _id: 1 } }
    );

    if (existingUser) {
      return sendResponse(res, 409, false, "Email already registered");
    }

    const hashedPassword = await bycriptUtils.hashPassword(password);
    const now = new Date();

    const userData = {
      username: normalizedUsername,
      email: normalizedEmail,
      password: hashedPassword,
      role: UserRole.USER,
      tokenVersion: 0,
      createdAt: now,
      updatedAt: now,
    };

    const result = await userCollection.insertOne(userData);

    const token = tokenUtils.generateToken(
      {
        userId: result.insertedId.toString(),
        email: userData.email,
        role: userData.role,
        username: userData.username,
        tokenVersion: userData.tokenVersion,
      },
      true
    );

    setAuthCookie(res, token, true);

    return sendResponse(res, 201, true, "User registered successfully", {
      user: serializeUser({ _id: result.insertedId, ...userData }),
    });
  } catch (error) {
    if (error.code === 11000) {
      return sendResponse(res, 409, false, "Email already registered");
    }

    console.error("Registration error:", error);
    return sendResponse(res, 500, false, "Internal server error");
  }
});

authRouter.post("/login", async (req, res) => {
  try {
    const { email, password, rememberMe } = req.body ?? {};

    if (
      typeof email !== "string" ||
      !email.trim() ||
      typeof password !== "string" ||
      !password
    ) {
      return sendResponse(res, 400, false, "Email and password are required");
    }

    const normalizedEmail = email.trim().toLowerCase();
    const { userCollection } = getCollections();

    const user = await userCollection.findOne({ email: normalizedEmail });

    if (!user) {
      return sendResponse(res, 401, false, "Invalid email or password");
    }

    const isPasswordCorrect = await bycriptUtils.comparePassword(
      password,
      user.password
    );

    if (!isPasswordCorrect) {
      return sendResponse(res, 401, false, "Invalid email or password");
    }

    if (![UserRole.USER, UserRole.ADMIN].includes(user.role)) {
      return sendResponse(res, 403, false, "Account access is not permitted");
    }

    const shouldRemember = rememberMe === true;
    const tokenVersion = user.tokenVersion ?? 0;

    const token = tokenUtils.generateToken(
      {
        userId: user._id.toString(),
        email: user.email,
        role: user.role,
        username: user.username,
        tokenVersion,
      },
      shouldRemember
    );

    setAuthCookie(res, token, shouldRemember);

    return sendResponse(res, 200, true, "Login successful", {
      user: serializeUser(user),
    });
  } catch (error) {
    console.error("Login error:", error);
    return sendResponse(res, 500, false, "Internal server error");
  }
});

authRouter.get("/me", async (req, res) => {
  try {
    const token = req.cookies?.[COOKIE_NAME];

    if (!token) {
      return sendResponse(res, 401, false, "Not authenticated");
    }

    const decodedToken = jwt.verify(token, envConfig.JWT_SECRET);

    if (
      typeof decodedToken === "string" ||
      !decodedToken.userId ||
      !ObjectId.isValid(decodedToken.userId)
    ) {
      clearAuthCookie(res);
      return sendResponse(res, 401, false, "Invalid token");
    }

    const { userCollection } = getCollections();

    const user = await userCollection.findOne(
      { _id: new ObjectId(decodedToken.userId) },
      {
        projection: {
          username: 1,
          email: 1,
          role: 1,
          tokenVersion: 1,
          createdAt: 1,
        },
      }
    );

    if (!user) {
      clearAuthCookie(res);
      return sendResponse(res, 401, false, "User account no longer exists");
    }

    if ((decodedToken.tokenVersion ?? 0) !== (user.tokenVersion ?? 0)) {
      clearAuthCookie(res);
      return sendResponse(
        res,
        401,
        false,
        "Session expired. Please login again"
      );
    }

    return sendResponse(res, 200, true, "Authenticated successfully", {
      user: serializeUser(user),
    });
  } catch (error) {
    if (
      error.name === "JsonWebTokenError" ||
      error.name === "TokenExpiredError"
    ) {
      clearAuthCookie(res);
      return sendResponse(res, 401, false, "Invalid or expired token");
    }

    console.error("Authentication error:", error);
    return sendResponse(res, 500, false, "Internal server error");
  }
});

authRouter.post("/logout", (req, res) => {
  clearAuthCookie(res);
  return sendResponse(res, 200, true, "Logout successful");
});

authRouter.patch(
  "/password",
  checkAuth(UserRole.USER, UserRole.ADMIN),
  async (req, res) => {
    try {
      const userID = req.user?.userId;
      const { currentPassword, newPassword, confirmPassword } = req.body ?? {};

      if (!ObjectId.isValid(userID)) {
        return sendResponse(res, 401, false, "Invalid authentication");
      }

      if (
        typeof currentPassword !== "string" ||
        typeof newPassword !== "string" ||
        typeof confirmPassword !== "string" ||
        !currentPassword ||
        !newPassword ||
        !confirmPassword
      ) {
        return sendResponse(res, 400, false, "All password fields are required");
      }

      if (!isValidPassword(newPassword)) {
        return sendResponse(
          res,
          400,
          false,
          "Password must be at least 8 characters and no more than 72 bytes"
        );
      }

      if (newPassword !== confirmPassword) {
        return sendResponse(res, 400, false, "New passwords do not match");
      }

      if (currentPassword === newPassword) {
        return sendResponse(
          res,
          400,
          false,
          "New password must be different from current password"
        );
      }

      const { userCollection } = getCollections();
      const user = await userCollection.findOne({ _id: new ObjectId(userID) });

      if (!user) {
        return sendResponse(res, 404, false, "User not found");
      }

      const isPasswordCorrect = await bycriptUtils.comparePassword(
        currentPassword,
        user.password
      );

      if (!isPasswordCorrect) {
        return sendResponse(res, 400, false, "Current password is incorrect");
      }

      const hashedPassword = await bycriptUtils.hashPassword(newPassword);

      const result = await userCollection.updateOne(
        { _id: user._id, password: user.password },
        {
          $set: { password: hashedPassword, updatedAt: new Date() },
          $inc: { tokenVersion: 1 },
        }
      );

      if (result.modifiedCount !== 1) {
        return sendResponse(
          res,
          409,
          false,
          "Password update conflict. Please try again"
        );
      }

      clearAuthCookie(res);
      return sendResponse(
        res,
        200,
        true,
        "Password updated successfully. Please login again"
      );
    } catch (error) {
      console.error("Password update error:", error);
      return sendResponse(res, 500, false, "Internal server error");
    }
  }
);

export default authRouter;