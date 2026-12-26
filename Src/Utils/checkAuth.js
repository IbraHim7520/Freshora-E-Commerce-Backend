import { ObjectId } from "mongodb";
import tokenUtils from "./token.js";
import envConfig from "../Configs/envConfig.js";
import { getCollections } from "../Configs/dbCollections.js";

const COOKIE_NAME = "token";
const IS_PROD = envConfig.NODE_ENV === "production";

const clearTokenCookie = (res) => {
  res.clearCookie(COOKIE_NAME, {
    httpOnly: true,
    secure: IS_PROD,
    sameSite: IS_PROD ? "none" : "lax",
    path: "/",
  });
};

export const checkAuth = (...allowedRoles) => {
  const roles = allowedRoles.flat(Infinity);

  return async (req, res, next) => {
    try {
      const token = req.cookies?.[COOKIE_NAME];

      if (!token) {
        return res.status(401).json({
          success: false,
          message: "Authentication required",
          data: null,
        });
      }

      const decoded = tokenUtils.verifyToken(token);

      if (
        !decoded ||
        typeof decoded.userId !== "string" ||
        !ObjectId.isValid(decoded.userId)
      ) {
        clearTokenCookie(res);
        return res.status(401).json({
          success: false,
          message: "Invalid or expired token",
          data: null,
        });
      }

      const { userCollection } = getCollections();

      const user = await userCollection.findOne(
        { _id: new ObjectId(decoded.userId) },
        { projection: { password: 0 } }
      );

      if (!user) {
        clearTokenCookie(res);
        return res.status(401).json({
          success: false,
          message: "User account no longer exists",
          data: null,
        });
      }

      if ((decoded.tokenVersion ?? 0) !== (user.tokenVersion ?? 0)) {
        clearTokenCookie(res);
        return res.status(401).json({
          success: false,
          message: "Session expired. Please login again",
          data: null,
        });
      }

      if (roles.length > 0 && !roles.includes(user.role)) {
        return res.status(403).json({
          success: false,
          message: "You do not have permission to perform this action",
          data: null,
        });
      }

      req.user = {
        userId: user._id.toString(),
        username: user.username,
        email: user.email,
        role: user.role,
        tokenVersion: user.tokenVersion ?? 0,
      };

      return next();
    } catch (error) {
      console.error("Authentication middleware error:", error);
      return res.status(500).json({
        success: false,
        message: "Internal server error",
        data: null,
      });
    }
  };
};