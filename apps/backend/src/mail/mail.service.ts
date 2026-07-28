import 'dotenv/config';
import { Injectable } from '@nestjs/common';
import * as nodemailer from 'nodemailer';

// Sends email through an SMTP server. In dev that's Mailpit (localhost:1025),
// which captures messages so nothing actually leaves your machine.
@Injectable()
export class MailService {
  private readonly transporter = nodemailer.createTransport({
    host: process.env.MAIL_HOST ?? 'localhost',
    port: Number(process.env.MAIL_PORT ?? 1025),
    secure: false,
  });

  async sendActivation(to: string, token: string): Promise<void> {
    const base = process.env.APP_BASE_URL ?? 'http://localhost:3000';
    const link = `${base}/accounts/verify?token=${token}`;
    await this.transporter.sendMail({
      from: process.env.MAIL_FROM ?? 'rATS <no-reply@rats.local>',
      to,
      subject: 'Activate your rATS account',
      html:
        `<p>Welcome to rATS!</p>` +
        `<p>Click the link below to activate your account:</p>` +
        `<p><a href="${link}">${link}</a></p>` +
        `<p>This link expires in 24 hours.</p>`,
    });
  }

  async sendPasswordReset(to: string, token: string): Promise<void> {
    const base = process.env.APP_BASE_URL ?? 'http://localhost:3000';
    const link = `${base}/auth/reset-password?token=${token}`;
    await this.transporter.sendMail({
      from: process.env.MAIL_FROM ?? 'rATS <no-reply@rats.local>',
      to,
      subject: 'Reset your rATS password',
      html:
        `<p>We received a request to reset your password.</p>` +
        `<p>Click the link below to choose a new one:</p>` +
        `<p><a href="${link}">${link}</a></p>` +
        `<p>This link expires in 1 hour. If you didn't request this, ignore this email.</p>`,
    });
  }
}
