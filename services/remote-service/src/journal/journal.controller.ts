import { Controller, Get, Inject, Query } from "@nestjs/common";
import { z } from "zod";
import { Requires } from "../auth/decorators";
import { ok, ZodPipe } from "../common/api";
import { isoDate, listLimit } from "../common/query";
import { DB, type Db } from "../db/types";
import { readJournal } from "./journal-reader";

const querySchema = z.object({
  from: isoDate.optional(),
  to: isoDate.optional(),
  engineerId: z.string().uuid().optional(),
  action: z.string().trim().min(1).max(64).optional(),
  before: z.coerce.number().int().positive().optional(),
  limit: listLimit,
});

/** Чтение журнала. Писать в журнал можно только через appendJournal. */
@Controller("journal")
export class JournalController {
  constructor(@Inject(DB) private readonly db: Db) {}

  @Get()
  @Requires("view")
  async list(@Query(new ZodPipe(querySchema)) query: z.infer<typeof querySchema>) {
    return ok(await readJournal(this.db, query));
  }
}
