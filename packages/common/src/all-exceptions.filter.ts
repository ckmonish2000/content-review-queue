import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus } from "@nestjs/common";
import { failure } from "./api-envelope";

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse();
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse() as any;
      const code = body?.code ?? "HTTP_ERROR";
      const message = body?.message ?? exception.message;
      return res.status(status).json(failure(code, message));
    }
    return res
      .status(HttpStatus.INTERNAL_SERVER_ERROR)
      .json(failure("INTERNAL", "Unexpected error"));
  }
}
