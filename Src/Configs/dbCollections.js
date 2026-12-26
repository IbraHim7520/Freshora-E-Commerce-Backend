import { getDB } from "./dbConfig.js";

export const getCollections = () => {
  const db = getDB();

  return {
    categoryCollection: db.collection("categories"),
    productCollection: db.collection("products"),
    userCollection: db.collection("users"),
    cartCollection: db.collection("carts"),
    orderCollection: db.collection("orders"),
    reviewCollection: db.collection("reviews"),
  };
};