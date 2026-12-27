import mongoose from 'mongoose';

const areaSchema = new mongoose.Schema({
  _id: String,
  revision: { type: Number, default: 0 },
}, { timestamps: true, versionKey: false });
areaSchema.index({ updatedAt: 1 }, { expireAfterSeconds: 86400 });

export default mongoose.model('IssueArea', areaSchema);
