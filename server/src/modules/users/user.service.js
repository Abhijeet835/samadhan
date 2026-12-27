import { isPreviewAccount } from './sample.js';
import { ApiError } from '../../utils/apiResponse.js';
import bcrypt from 'bcrypt';
import User from './user.model.js';
import Helper from '../helpers/helper.model.js';
import {
  createTokenPayload,
  generateAccessToken,
  generateRefreshToken,
  normalizeRole,
} from '../../utils/jwt.util.js';

function sanitizeUser(user, hasHelperProfile = false) {
  const userObject = typeof user.toObject === 'function' ? user.toObject() : { ...user };
  delete userObject.password;
  delete userObject.sessionVersion;
  userObject.role = normalizeRole(userObject.role);
  userObject.hasHelperProfile = Boolean(hasHelperProfile);
  return userObject;
}

async function sanitizeUserWithFlags(user) {
  const hasHelper = Boolean(await Helper.exists({ userId: user._id }));
  return sanitizeUser(user, hasHelper);
}

const SALT_ROUNDS = 10;

/**
 * Register a new user
 * @param {Object} userData - User registration data
 * @returns {Promise<Object>} Created user and tokens
 */
export async function registerUser(userData) {
  if (isPreviewAccount(userData) || userData.email.endsWith('@try.samadhan.invalid')) throw new ApiError('Use a real email address.', 400, 'RESERVED_EMAIL');
  // Check if user already exists
  const existingUser = await User.findOne({ email: userData.email });
  if (existingUser) {
    throw new ApiError('Email already registered', 409, 'EMAIL_EXISTS');
  }

  // Check phone uniqueness
  const existingPhone = await User.findOne({ phone: userData.phone });
  if (existingPhone) {
    throw new ApiError('Phone already registered', 409, 'PHONE_EXISTS');
  }

  // Hash password
  const hashedPassword = await bcrypt.hash(userData.password, SALT_ROUNDS);

  // Create user
  const user = await User.create({
    ...userData,
    password: hashedPassword,
  });

  // Generate tokens
  const payload = createTokenPayload(user);
  const accessToken = generateAccessToken(payload);
  const refreshToken = generateRefreshToken(payload);

  // Return user without password
  return {
    user: sanitizeUser(user, false),
    accessToken,
    refreshToken,
  };
}

/**
 * Login user with email and password
 * @param {string} email - User email
 * @param {string} password - User password
 * @returns {Promise<Object>} User and tokens
 */
export async function loginUser(email, password) {
  // Find user with password field
  const user = await User.findOne({ email }).select('+password');

  if (!user) {
    throw new ApiError('Invalid email or password', 401, 'INVALID_CREDENTIALS');
  }

  if (!user.isActive || isPreviewAccount(user)) {
    throw new ApiError('Account disabled', 403, 'ACCOUNT_DISABLED');
  }

  // Verify password
  const isPasswordValid = await bcrypt.compare(password, user.password);

  if (!isPasswordValid) {
    throw new ApiError('Invalid email or password', 401, 'INVALID_CREDENTIALS');
  }

  // Update last login
  user.lastLoginAt = new Date();
  await user.save();

  // Generate tokens
  const payload = createTokenPayload(user);
  const accessToken = generateAccessToken(payload);
  const refreshToken = generateRefreshToken(payload);

  // Return user without password
  return {
    user: await sanitizeUserWithFlags(user),
    accessToken,
    refreshToken,
  };
}

/**
 * Get user profile by ID
 * @param {string} userId - User ID
 * @returns {Promise<Object>} User profile
 */
export async function getUserProfile(userId) {
  const user = await User.findById(userId);

  if (!user) {
    throw new ApiError('User not found', 404, 'USER_NOT_FOUND');
  }

  return sanitizeUserWithFlags(user);
}

/**
 * Update user profile
 * @param {string} userId - User ID
 * @param {Object} updates - Profile updates
 * @returns {Promise<Object>} Updated user
 */
export async function updateUserProfile(userId, updates) {
  const user = await User.findById(userId);

  if (!user) {
    throw new ApiError('User not found', 404, 'USER_NOT_FOUND');
  }

  // Check phone uniqueness if updating phone
  if (updates.phone && updates.phone !== user.phone) {
    const existingPhone = await User.findOne({ phone: updates.phone });
    if (existingPhone) {
      throw new ApiError('Phone already registered', 409, 'PHONE_EXISTS');
    }
  }

  // Handle home location updates
  if (updates.homeLocation) {
    user.homeLocation = {
      type: 'Point',
      coordinates: updates.homeLocation.coordinates,
      address: updates.homeLocation.address,
      city: updates.homeLocation.city,
      state: updates.homeLocation.state,
      pincode: updates.homeLocation.pincode,
    };
    delete updates.homeLocation;
  }

  if (updates.emailUpdates && !user.isEmailVerified) throw new ApiError('Verify the email address first', 409, 'EMAIL_NOT_VERIFIED');
  if (updates.phone && updates.phone !== user.phone) user.isPhoneVerified = false;
  // Apply other updates
  Object.assign(user, updates);

  await user.save();

  return sanitizeUserWithFlags(user);
}

/**
 * Change user password
 * @param {string} userId - User ID
 * @param {string} currentPassword - Current password
 * @param {string} newPassword - New password
 * @returns {Promise<void>}
 */
export async function changePassword(userId, currentPassword, newPassword) {
  const user = await User.findById(userId).select('+password');

  if (!user) {
    throw new ApiError('User not found', 404, 'USER_NOT_FOUND');
  }

  // Verify current password
  const isPasswordValid = await bcrypt.compare(currentPassword, user.password);

  if (!isPasswordValid) {
    throw new ApiError('Current password is incorrect', 400, 'INVALID_PASSWORD');
  }

  // Hash and save new password
  const password = await bcrypt.hash(newPassword, SALT_ROUNDS);
  const updated = await User.findOneAndUpdate({ _id: userId, password: user.password, isActive: true },
    { $inc: { sessionVersion: 1 }, $set: { password } }, { returnDocument: 'after' });
  if (!updated) throw new ApiError('Please sign in again', 401, 'INVALID_TOKEN');
  const payload = createTokenPayload(updated);
  return { accessToken: generateAccessToken(payload), refreshToken: generateRefreshToken(payload) };
}

/**
 * Switch user mode (GLOBAL/LOCAL)
 * @param {string} userId - User ID
 * @param {string} mode - Mode to switch to
 * @returns {Promise<Object>} Updated user
 */
export async function switchMode(userId, mode) {
  const user = await User.findById(userId);

  if (!user) {
    throw new ApiError('User not found', 404, 'USER_NOT_FOUND');
  }

  user.activeMode = mode;
  await user.save();

  return sanitizeUserWithFlags(user);
}

/**
 * Refresh access token
 * @param {string} userId - User ID from refresh token
 * @returns {Promise<Object>} New tokens
 */
export async function refreshAccessToken(userId, version) {
  const user = await User.findById(userId);

  if (!user) {
    throw new ApiError('User not found', 404, 'USER_NOT_FOUND');
  }

  if (!user.isActive || isPreviewAccount(user)) {
    throw new ApiError('Account disabled', 403, 'ACCOUNT_DISABLED');
  }

  if (version !== user.sessionVersion) throw new ApiError('Please sign in again', 401, 'INVALID_TOKEN');
  const payload = createTokenPayload(user);
  const accessToken = generateAccessToken(payload);
  const refreshToken = generateRefreshToken(payload);

  return {
    accessToken,
    refreshToken,
  };
}
