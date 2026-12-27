import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  url: { type: String, required: true, unique: true, maxlength: 1200 },
}, { timestamps: true, versionKey: false });

export default mongoose.model('ImageUpload', schema);
