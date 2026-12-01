export class CliError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly exitCode = 1,
    readonly responseAccepted = false,
  ) {
    super(message);
  }
}
