export class HarnessProblem extends Error {}

export function reportProblem(handler) {
  return async (...args) => {
    try {
      return await handler(...args)
    } catch (error) {
      if (error instanceof HarnessProblem) return { text: error.message, status: 'error' }
      throw error
    }
  }
}
