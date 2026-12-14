import type { MiddlewareHandler } from "hono";
import { validator } from "hono/validator";
import type { z } from "zod";
import type { AppEnv } from "./context";
import { zodErrorToResponse } from "./responses";

type ValidatorTarget = "json" | "query" | "param";

type RpcValidatorInput<
	Target extends ValidatorTarget,
	Input,
> = Target extends "json" ? Input : { [K in keyof Input]: string | string[] };

// RPC clients send raw inputs. Handlers receive the schema's parsed output.
type RpcValidator<
	Target extends ValidatorTarget,
	T extends z.ZodType,
> = MiddlewareHandler<
	AppEnv,
	string,
	{
		in: { [K in Target]: RpcValidatorInput<Target, z.input<T>> };
		out: { [K in Target]: z.output<T> };
	}
>;

function zodValidator<Target extends ValidatorTarget, T extends z.ZodType>(
	target: Target,
	schema: T
): RpcValidator<Target, T> {
	return validator(target, (value, c) => {
		const parsed = schema.safeParse(value);
		if (!parsed.success) {
			return c.json(zodErrorToResponse(parsed.error), 400);
		}
		return parsed.data;
	}) as RpcValidator<Target, T>;
}

export const jsonValidator = <T extends z.ZodType>(schema: T) =>
	zodValidator("json", schema);

export const queryValidator = <T extends z.ZodType>(schema: T) =>
	zodValidator("query", schema);

export const paramValidator = <T extends z.ZodType>(schema: T) =>
	zodValidator("param", schema);
