import { Inject, Injectable } from "@nestjs/common";
import { CLOCK, type Clock, DB, type Db } from "../db/types";
import { applyCmdbSnapshot, type CmdbCard, type CmdbSnapshotResult } from "./cmdb-snapshot";
import { lockEnabled, markExchange } from "./exchange";

/** Оборудование из деска: копия карточек, список ПК для деска и привязки, сделанные в деске. */
@Injectable()
export class DeskCmdbService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async applySnapshot(cards: readonly CmdbCard[]): Promise<CmdbSnapshotResult> {
    const now = this.clock.now();
    await markExchange(this.db, now);
    return this.db.transaction(async (tx) => {
      await lockEnabled(tx);
      return applyCmdbSnapshot(tx, cards, now);
    });
  }
}
