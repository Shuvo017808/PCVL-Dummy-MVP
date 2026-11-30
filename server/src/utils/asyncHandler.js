/**
 * Wraps async Express route handlers and middleware so rejected promises
 * forward directly to Express error handling.
 */
export function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}
