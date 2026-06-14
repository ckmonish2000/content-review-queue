import { Body, Controller, Post } from "@nestjs/common";
import { LoginDto } from "@crq/shared";
import { AuthService } from "./auth.service";
import { success } from "../common/api-envelope";

@Controller("auth")
export class AuthController {
  constructor(private auth: AuthService) {}
  @Post("login")
  async login(@Body() dto: LoginDto) { return success(await this.auth.login(dto)); }
}
