import crypto from 'crypto';
import { ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';
import { AppError } from '../lib/errors.js';

export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  if (err instanceof ZodError) {
    const details = err.errors.flatMap((e) => {
      if (e.code === 'unrecognized_keys') {
        return (e as any).keys.map((k: string) => ({
          field: k,
          issue: 'Unrecognized key'
        }));
      }
      return [
        {
          field: e.path.join('.'),
          issue: e.message
        }
      ];
    });

    res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Validation failed',
        details
      }
    });
    return;
  }

  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
        details: err.details
      }
    });
    return;
  }

  // Fallback for unhandled / internal errors (F-17 / NFR-12)
  const requestId = crypto.randomUUID();
  console.error(
    JSON.stringify({
      level: 'error',
      event: 'UNHANDLED_INTERNAL_ERROR',
      requestId,
      method: req.method,
      path: req.path,
      errorName: err instanceof Error ? err.name : typeof err,
      errorMessage: err instanceof Error ? err.message : String(err)
    })
  );

  res.status(500).json({
    error: {
      code: 'INTERNAL_ERROR',
      message: 'An unexpected error occurred.',
      details: []
    }
  });
};
