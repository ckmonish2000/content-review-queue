import { BadRequestException, Injectable } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { isLocale, LoginDto, LoginResponse } from "@crq/shared";
import { ReviewersRepository } from "@crq/db";

@Injectable()
export class AuthService {
  constructor(
    private reviewers: ReviewersRepository,
    private jwt: JwtService,
  ) {}

  async login(dto: LoginDto): Promise<LoginResponse> {
    if (!dto.reviewer_id || !isLocale(dto.locale)) {
      throw new BadRequestException({
        code: "BAD_LOGIN",
        message: "reviewer_id and valid locale required",
      });
    }
    const row = await this.reviewers.upsert(dto.reviewer_id, dto.locale);
    const token = await this.jwt.signAsync({
      sub: row.id,
      reviewer_id: row.reviewerId,
      locale: row.locale,
    });
    return { token, reviewer_id: row.reviewerId, locale: row.locale };
  }
}
