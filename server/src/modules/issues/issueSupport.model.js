import mongoose from 'mongoose';

const issueSupportSchema = new mongoose.Schema(
  {
    issueId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Issue',
      required: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    requestKey: { type: String, select: false },
    requestHash: { type: String, select: false },
    amountPaise: {
      type: Number,
      required: true,
      validate: {
        validator: (value) => Number.isInteger(value) && value >= 0,
        message: 'amountPaise must be a non-negative integer',
      },
    },
    isReporter: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
  },
);

// Old paid rows have no request key. The unique index covers both free
// reports and supports and prevents cross-account reuse of a request.
issueSupportSchema.index({ requestKey: 1 }, { unique: true, partialFilterExpression: { requestKey: { $type: 'string' } } });
issueSupportSchema.index({ userId: 1, createdAt: -1, _id: -1 });
issueSupportSchema.index({ issueId: 1, createdAt: 1, _id: 1 });

// One support per user per issue.
issueSupportSchema.index({ issueId: 1, userId: 1 }, { unique: true });

const IssueSupport = mongoose.model('IssueSupport', issueSupportSchema);

export default IssueSupport;
