import type { Service, ServiceKind } from "./types";

export type ServicePreset = {
	kind: Exclude<ServiceKind, "custom" | "all">;
	labelKey: string;
	protocol: "icmp" | "tcp" | "udp";
	port?: number;
};

export const SERVICE_PRESETS: ServicePreset[] = [
	{ kind: "ping", labelKey: "ping", protocol: "icmp" },
	{ kind: "https", labelKey: "https", protocol: "tcp", port: 443 },
	{ kind: "http", labelKey: "http", protocol: "tcp", port: 80 },
	{ kind: "ssh", labelKey: "ssh", protocol: "tcp", port: 22 },
	{ kind: "dns", labelKey: "dns", protocol: "udp", port: 53 },
];

export const serviceFromPreset = (kind: ServiceKind): Service => {
	if (kind === "all") return { kind: "all" };
	if (kind === "custom") return { kind: "custom", protocol: "tcp", port: 0 };
	const preset = SERVICE_PRESETS.find((p) => p.kind === kind);
	if (!preset) return { kind: "all" };
	return {
		kind,
		protocol: preset.protocol === "icmp" ? undefined : preset.protocol,
		port: preset.port,
	};
};

export const describeService = (service: Service): string => {
	if (service.kind === "all") return "all";
	if (service.kind === "ping") return "ping";
	if (service.kind === "custom") {
		const proto = service.protocol ?? "tcp";
		return service.port ? `${proto}/${service.port}` : proto;
	}
	const preset = SERVICE_PRESETS.find((p) => p.kind === service.kind);
	if (!preset) return service.kind;
	if (preset.port) return `${service.kind} ${preset.port}`;
	return service.kind;
};

/** Serialize services for @rule metadata */
export const encodeServices = (services: Service[]): string =>
	services
		.map((s) => {
			if (s.kind === "all") return "all";
			if (s.kind === "ping") return "ping";
			if (s.kind === "custom") {
				return `custom:${s.protocol ?? "tcp"}:${s.port ?? 0}`;
			}
			const preset = SERVICE_PRESETS.find((p) => p.kind === s.kind);
			if (preset?.port) return `${s.kind}:${preset.port}`;
			return s.kind;
		})
		.join("|");

export const decodeServices = (raw: string): Service[] => {
	if (!raw.trim()) return [{ kind: "all" }];
	return raw.split("|").map((part) => {
		const [kind, a, b] = part.split(":");
		if (kind === "all") return { kind: "all" as const };
		if (kind === "ping") return { kind: "ping" as const };
		if (kind === "custom") {
			return {
				kind: "custom" as const,
				protocol: (a === "udp" ? "udp" : "tcp") as "tcp" | "udp",
				port: Number(b) || 0,
			};
		}
		const port = a ? Number(a) : undefined;
		const preset = SERVICE_PRESETS.find((p) => p.kind === kind);
		if (preset) {
			return {
				kind: preset.kind,
				protocol: preset.protocol === "icmp" ? undefined : preset.protocol,
				port: port ?? preset.port,
			};
		}
		return { kind: "all" as const };
	});
};
