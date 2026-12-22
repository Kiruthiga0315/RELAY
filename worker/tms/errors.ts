export type ReadOperation = 'ndr' | 'shipment' | 'pincode'

export type TmsErrorCode =
  | 'INVALID_REQUEST' | 'CONFIGURATION_ERROR' | 'AUTHENTICATION_FAILED'
  | 'NOT_FOUND_OR_INACCESSIBLE' | 'PROVIDER_REJECTED' | 'DEFERRED'
  | 'RATE_LIMITED' | 'TRANSIENT_NETWORK_FAILURE' | 'TIMEOUT' | 'ABORTED'
  | 'INVALID_RESPONSE' | 'PAGINATION_CYCLE'

export type TmsFailure = {
  ok: false
  code: TmsErrorCode
  operation: ReadOperation
  retryable: boolean
  dispatch: 'not_dispatched' | 'attempted' | 'response_received'
  status?: number
  retryAt?: number
}

export type TmsResult<T> = { ok: true; value: T } | TmsFailure

export function failure(
  operation: ReadOperation,
  code: TmsErrorCode,
  metadata: Partial<Pick<TmsFailure, 'retryable' | 'dispatch' | 'status' | 'retryAt'>> = {},
): TmsFailure {
  return { ok: false, operation, code, retryable: false, dispatch: 'not_dispatched', ...metadata }
}
