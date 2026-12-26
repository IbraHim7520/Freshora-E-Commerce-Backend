import jwt from "jsonwebtoken";
import envConfig from "../Configs/envConfig.js";

const JWT_ALGORITHM = "HS256";
const DEFAULT_EXPIRY = "1h";
const REMEMBER_ME_EXPIRY = "7d";

const getSecret = () => {
  if (
    typeof envConfig.JWT_SECRET !== "string" ||
    envConfig.JWT_SECRET.length < 32
  ) {
    throw new Error("JWT_SECRET must be at least 32 characters long");
  }

  return envConfig.JWT_SECRET;
};

const generateToken = (payload, rememberMe = false) => {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error("Invalid token payload");
  }

  return jwt.sign(payload, getSecret(), {
    algorithm: JWT_ALGORITHM,
    expiresIn: rememberMe ? REMEMBER_ME_EXPIRY : DEFAULT_EXPIRY,
  });
};

const verifyToken = (userToken) => {
  try {
    if (typeof userToken !== "string" || !userToken) {
      return null;
    }

    const decoded = jwt.verify(userToken, getSecret(), {
      algorithms: [JWT_ALGORITHM],
    });

    if (!decoded || typeof decoded !== "object") {
      return null;
    }

    return decoded;
  } catch {
    return null;
  }
};

const tokenUtils = {
  generateToken,
  verifyToken,
};

export default tokenUtils;