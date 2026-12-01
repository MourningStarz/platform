import { z } from 'zod'

export const sdkErrorCodeSchema = z.enum([
  'TIMEOUT',
  'NOT_ALLOWED',
  'INVALID',
  'CONFLICT',
  'TOO_LARGE',
  'RATE_LIMITED',
  'UNSUPPORTED',
  'HOST_ERROR',
])

export type SdkErrorCode = z.infer<typeof sdkErrorCodeSchema>

/**
 * The serializable form of an error, as sent over the message channel.
 */
export const sdkErrorDataSchema = z.object({
  code: sdkErrorCodeSchema,
  message: z.string().max(1000),
})

export type SdkErrorData = z.infer<typeof sdkErrorDataSchema>

/**
 * Error thrown by the SDK on both sides of the channel.
 */
export class SdkError extends Error {
  readonly code: SdkErrorCode

  constructor(code: SdkErrorCode, message: string) {
    super(message)
    this.name = 'SdkError'
    this.code = code
  }

  toJSON(): SdkErrorData {
    return { code: this.code, message: this.message }
  }
}
