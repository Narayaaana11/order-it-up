import { Request, Response, NextFunction } from 'express';
import { subscriptionService, type FeatureKey } from '../services/subscription';

/**
 * Express middleware that enforces modular subscription feature entitlements.
 * Core POS routes (orders, bills, Free Bill UPI QR, basic reports, menu, staff)
 * are never gated by this middleware.
 *
 * Unconfigured local trial installs (where Cloud has not pushed a feature bundle yet)
 * retain full trial access until a plan/bundle is configured.
 */
export function requireEntitlement(feature: FeatureKey) {
  return (_req: Request, res: Response, next: NextFunction) => {
    const info = subscriptionService.getSubscriptionInfo();
    if (!info.isOperational) {
      return res.status(402).json({
        ok: false,
        code: 'SUBSCRIPTION_REQUIRED',
        error: 'Subscription is not active. Please renew to use this feature.',
      });
    }
    if (!info.isCustomBundle && info.status === 'trial') {
      return next();
    }
    if (!info.entitlements[feature]) {
      return res.status(403).json({
        ok: false,
        code: 'FEATURE_NOT_ENABLED',
        feature,
        error: `The "${feature}" add-on is not enabled for this restaurant.`,
      });
    }
    return next();
  };
}
