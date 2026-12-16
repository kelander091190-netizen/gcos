import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';
import {
  OPS_TASK_DEFAULT_LIMIT,
  OPS_TASK_MAX_LIMIT,
  OPS_TASK_MAX_OFFSET,
  OPS_TASK_PRIORITIES,
  OPS_TASK_STATES,
} from '../ops-task.service';

/**
 * Strict query-string integer parsing: only canonical non-negative decimal
 * integers ("0", "1", "200") are accepted. Empty string, negatives, decimals,
 * exponent notation, hex, whitespace, NaN, Infinity and leading zeros are
 * mapped to NaN so that @IsInt() rejects the request with HTTP 400.
 */
export function parseStrictQueryInt(value: unknown): unknown {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !/^(0|[1-9][0-9]{0,8})$/.test(value)) return Number.NaN;
  return Number(value);
}

/** Platform task-centre query. No tenant id is ever accepted from the client. */
export class OpsTaskListQueryDto {
  @IsOptional()
  @IsIn([...OPS_TASK_STATES])
  state?: string;

  @IsOptional()
  @IsIn([...OPS_TASK_PRIORITIES])
  priority?: string;

  @IsOptional()
  @IsString()
  @MinLength(26)
  @MaxLength(26)
  assigneeRef?: string;

  @IsOptional()
  @Transform(({ value }) => parseStrictQueryInt(value))
  @IsInt()
  @Min(1)
  @Max(OPS_TASK_MAX_LIMIT)
  limit?: number = OPS_TASK_DEFAULT_LIMIT;

  @IsOptional()
  @Transform(({ value }) => parseStrictQueryInt(value))
  @IsInt()
  @Min(0)
  @Max(OPS_TASK_MAX_OFFSET)
  offset?: number = 0;
}

/** Assignee is a server-known app_user id; never guessed from a display name. */
export class OpsTaskAssignDto {
  @IsString()
  @MinLength(26)
  @MaxLength(26)
  assigneeRef!: string;
}
