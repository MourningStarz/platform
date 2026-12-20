/**
 * Largest JSON size accepted for a `complete()` result, counted as UTF-8 bytes of
 * `JSON.stringify(result)`. The client checks it before sending and the host checks it again on
 * receipt.
 */
export const MAX_RESULT_BYTES = 4096
