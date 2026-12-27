import mongoose from 'mongoose';

// Shared across workers so scaling the API does not multiply the daily budget.
// No prompt, response, user identifier or location is kept here.
const schema = new mongoose.Schema({
  _id: { type: String, required: true },
  requests: { type: Number, required: true },
  chatRequests: Number,
  expiresAt: { type: Date, required: true, expires: 0 },
});
export default mongoose.model('AiUsage', schema);
