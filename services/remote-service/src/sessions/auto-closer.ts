import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from "@nestjs/common";
import { SessionsService } from "./sessions.service";

/** Как часто искать забытые сеансы. */
export const AUTO_CLOSE_INTERVAL_MS = 10 * 60 * 1000;

/** Раз в 10 минут закрывает незакрытые сеансы старше 12 часов. Сбой — в лог, без падения. */
@Injectable()
export class SessionAutoCloser implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger("SessionAutoCloser");
  private timer: NodeJS.Timeout | undefined;

  constructor(@Inject(SessionsService) private readonly sessions: SessionsService) {}

  onModuleInit(): void {
    this.timer = setInterval(() => void this.tick(), AUTO_CLOSE_INTERVAL_MS);
    // Таймер не держит процесс: сервис останавливается, не дожидаясь проверки.
    this.timer.unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  private async tick(): Promise<void> {
    try {
      const closed = await this.sessions.autoCloseStale();
      if (closed > 0) this.logger.log(`Закрыто забытых сеансов: ${closed}`);
    } catch (error) {
      this.logger.error(`Автозакрытие сеансов не удалось: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
