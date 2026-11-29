import { type Annotations, oneOf as piOneOf, type Schema } from "@earendil-works/pi-schema";

export { arr, bool, int, num, obj, opt, str, union, unknown } from "@earendil-works/pi-schema";

type EnumValue = string | number | boolean | null;

function inferEnumType(values: readonly EnumValue[]): "string" | "number" | "boolean" | undefined {
	if (values.length === 0) return undefined;
	const first = typeof values[0];
	if ((first === "string" || first === "number" || first === "boolean") && values.every((v) => typeof v === first)) {
		return first;
	}
	return undefined;
}

/**
 * Like pi-schema's `oneOf`, adding an explicit JSON Schema `type` when all enum values share a primitive type.
 * Strict OpenAI-compatible providers (e.g. Moonshot / Kimi) reject `enum` properties that omit `type`.
 */
export function oneOf<const V extends readonly EnumValue[]>(values: V, options?: Annotations<V[number]>): Schema<V[number]> {
	const type = inferEnumType(values);
	const schema = piOneOf(values, options);
	return (type ? { type, ...schema } : schema) as Schema<V[number]>;
}
