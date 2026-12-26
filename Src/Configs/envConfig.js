const envConfig = {
  PORT: Number(process.env.PORT) || 5050,
  NODE_ENV: process.env.NODE_ENV || "development",
  DB_NAME: process.env.DB_NAME || "Freshora",
  BACKEND_LOCAL_URL: process.env.BACKEND_LOCAL_URL || "http://localhost:5050",
  BACKEND_PRODUCTION_URL: process.env.BACKEND_PRODUCTION_URL || "",
  MONGODB_URL: process.env.MONGO_URI || "",
  BASE_URL: process.env.BASE_URL || "http://localhost:5050/api/v1",
  FRONT_END_URL: process.env.FRONT_END_URL || "http://localhost:5173",
  JWT_SECRET: process.env.JWT_SECRET || "",
  CLOUD_API_CLOUD_NAME: process.env.CLOUD_API_CLOUD_NAME || "",
  CLOUD_API_KEY: process.env.CLOUD_API_KEY || "",
  CLOUD_API_SECRET: process.env.CLOUD_API_SECRET || "",
};

export default envConfig;