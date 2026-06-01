import mongoose, { Schema, Document } from 'mongoose';
import { IUser, UserRole } from '@shared/common';

export interface UserDocument extends Omit<IUser, '_id'>, Document {}

const UserSchema = new Schema<UserDocument>(
  {
    email: {
      type: String,
      required: true,
      unique: true,       // MongoDB creates an index automatically
      lowercase: true,    // Normalize emails
      trim: true,
    },
    password: {
      type: String,
      required: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    role: {
      type: String,
      enum: Object.values(UserRole),
      default: UserRole.USER,
    },
  },
  {
    timestamps: true, // Adds createdAt and updatedAt automatically
  }
);

export const User = mongoose.model<UserDocument>('User', UserSchema);
