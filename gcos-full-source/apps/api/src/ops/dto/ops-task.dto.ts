import { IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { OPS_TASK_PRIORITIES, OPS_TASK_STATES } from '../ops-task.service';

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
  @IsString()
  @MaxLength(10)
  limit?: string;

  @IsOptional()
  @IsString()
  @MaxLength(10)
  offset?: string;
}

/** Assignee is a server-known app_user id; never guessed from a display name. */
export class OpsTaskAssignDto {
  @IsString()
  @MinLength(26)
  @MaxLength(26)
  assigneeRef!: string;
}
