export const success = <T>(data: T) => ({ data, error: null });
export const failure = (code: string, message: string) => ({
  data: null,
  error: { code, message },
});
