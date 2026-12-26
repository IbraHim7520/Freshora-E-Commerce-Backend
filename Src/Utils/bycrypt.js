import bcrypt from "bcrypt";

const SALT_ROUNDS = 12;

const hashPassword = async (password) => {
  if (typeof password !== "string" || !password) {
    throw new Error("Invalid password");
  }

  return bcrypt.hash(password, SALT_ROUNDS);
};

const comparePassword = async (password, hashedPassword) => {
  if (
    typeof password !== "string" ||
    typeof hashedPassword !== "string" ||
    !password ||
    !hashedPassword
  ) {
    return false;
  }

  return bcrypt.compare(password, hashedPassword);
};

const bycriptUtils = {
  hashPassword,
  comparePassword,
};

export default bycriptUtils;