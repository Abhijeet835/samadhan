import mongoose from 'mongoose';

const codeSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  purpose: { type: String, enum: ['VERIFY', 'RESET'], required: true },
  version: { type: Number, required: true },
  hash: { type: String, required: true, select: false },
  sentAt: { type: Date, required: true },
  expiresAt: { type: Date, required: true, expires: 0 },
  attempts: { type: Number, default: 0 },
});
codeSchema.index({ userId: 1, purpose: 1 }, { unique: true });

export default mongoose.model('AccountCode', codeSchema);
