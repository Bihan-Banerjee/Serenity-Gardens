import User from "../models/User.js";

/**
 * Finds a user by email without being case sensitive.
 *
 * Accounts are stored lowercased, but any created before that kept whatever
 * casing was typed, so the exact form is tried as a fallback and those users
 * can still sign in. Both lookups are plain equality against the unique index,
 * so a non-string (or an object holding a query operator) never reaches the
 * database.
 */
export const findUserByEmail = async (email) => {
  if (typeof email !== "string") return null;

  const trimmed = email.trim();
  if (!trimmed) return null;

  const lowered = trimmed.toLowerCase();

  const user = await User.findOne({ email: lowered });
  if (user || lowered === trimmed) return user;

  return User.findOne({ email: trimmed });
};

export const normaliseEmail = (email) => email.trim().toLowerCase();
