'use strict';
// Collection membership is independent of user-defined labels and ownership text.
// Missing membership is the backwards-compatible value for existing cars.
type Membership = 'collection' | 'wishlist';
type Member = { collectionStatus?: string; archived?: boolean } | null | undefined;
const status = (car: Member): string => car?.collectionStatus ?? 'collection';
const isWishlist = (car: Member): boolean => status(car) === 'wishlist';
const active = (car: Member): boolean => !!car && !car.archived && !isWishlist(car);
function validate(value: unknown): Membership {
  if (!['collection', 'wishlist'].includes(value as string)) throw Error('Invalid car collection status.');
  return value as Membership;
}
function unchanged(car: Member, input: Record<string, unknown>): void {
  if (Object.hasOwn(input, 'collectionStatus') && validate(input.collectionStatus) !== status(car))
    throw Error('Collection membership cannot be changed through ordinary car edits.');
}
function physical(car: Member): void {
  if (isWishlist(car))
    throw Object.assign(Error('Mark this Wishlist car as purchased before using physical car or racing actions.'), {
      code: 'CAR_WISHLIST',
      apiCode: 'CAR_WISHLIST',
      httpStatus: 409
    });
}
const api = { status, isWishlist, active, validate, unchanged, physical };
module.exports = api;
export type CarMembership = typeof api;
