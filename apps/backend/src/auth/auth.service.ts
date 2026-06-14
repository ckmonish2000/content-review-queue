import { BadRequestException, Inject, Injectable } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { isLocale, LoginDto, LoginResponse } from "@crq/shared";
import { DB, Db } from "../database/database.module";
import { reviewers } from "../database/schema";

@Injectable()
export class AuthService {
  constructor(@Inject(DB) private db: Db, private jwt: JwtService) {}

  async login(dto: LoginDto): Promise<LoginResponse> {
    if (!dto.reviewer_id || !isLocale(dto.locale)) {
      throw new BadRequestException({ code: "BAD_LOGIN", message: "reviewer_id and valid locale required" });
    }
    const [row] = await this.db.insert(reviewers)
      .values({ reviewerId: dto.reviewer_id, locale: dto.locale })
      .onConflictDoUpdate({ target: reviewers.reviewerId, set: { locale: dto.locale } })
      .returning();
    const token = await this.jwt.signAsync({ sub: row.id, reviewer_id: row.reviewerId, locale: row.locale });
    return { token, reviewer_id: row.reviewerId, locale: row.locale };
  }
}
