import { v2 as cloudinary } from "cloudinary";
import envConfig from "./envConfig.js";

if (
  envConfig.CLOUD_API_CLOUD_NAME &&
  envConfig.CLOUD_API_KEY &&
  envConfig.CLOUD_API_SECRET
) {
  cloudinary.config({
    cloud_name: envConfig.CLOUD_API_CLOUD_NAME,
    api_key: envConfig.CLOUD_API_KEY,
    api_secret: envConfig.CLOUD_API_SECRET,
    secure: true,
  });
}

export default cloudinary;