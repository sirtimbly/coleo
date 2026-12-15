import { defineConfig } from "vitepress";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
	title: "Coleo",
	description:
		"Turn a Markdown plan into tasks for coding agents. Track who’s working on what and review the results.",
	titleTemplate: ":title | Coleo",
	sitemap: {
		hostname: "https://coleo.dev",
	},
	// Repository notes are retained for contributors, but are not public pages.
	// Keep this boundary in sync with docs/maintenance/docs-publishing.md.
	srcExclude: [
		"maintenance/**",
		"research/**",
		"workbench/**",
		"diagrams/**",
		"usage/**",
		"THEME_SYSTEM.md",
		"architecture/agent-context.md",
		"architecture/context.md",
		"architecture/data.md",
		"architecture/deployment.md",
		"architecture/distributed.md",
		"architecture/governance.md",
		"architecture/image-attachments.md",
		"architecture/nats-agents.md",
		"architecture/phases.md",
		"architecture/project-management.md",
		"architecture/questions.md",
		"architecture/structure.md",
		"architecture/task-deletion-workflow.md",
	],
	ignoreDeadLinks: false,
	markdown: {
		theme: {
			light: "github-light",
			dark: "github-dark-high-contrast",
		},
	},
	themeConfig: {
		// Shown in the default VitePress navbar on documentation pages
		logo: "/coleo-logo.png",
		sidebar: {
			"/": [
				{
					text: "Start here",
					items: [
						{ text: "Try Coleo with two agents", link: "/guides/getting-started" },
						{ text: "Setup wizard", link: "/guides/setup" },
					],
				},
				{
					text: "Manage a project",
					items: [
						{ text: "Write and revise a plan", link: "/guides/how-planning-works" },
						{ text: "Track tasks", link: "/guides/task-workflow" },
						{ text: "Review requests in the Inbox", link: "/guides/inbox" },
						{ text: "Troubleshoot a blocked plan", link: "/guides/planning-gate" },
					],
				},
				{
					text: "Clients",
					items: [
						{ text: "Workspace CLI and TUI", link: "/guides/workspace-client" },
						{ text: "macOS app", link: "/guides/installation#macos-application" },
					],
				},
				{
					text: "Operating Coleo",
					items: [
						{ text: "Component installation", link: "/guides/installation" },
						{ text: "Host operator CLI", link: "/guides/cli" },
						{ text: "Docker", link: "/guides/docker" },
						{ text: "Versions and Upgrades", link: "/guides/versioning" },
						{ text: "IMAP Gateway", link: "/guides/imap-gateway" },
					],
				},
				{
					text: "Architecture",
					items: [
						{ text: "Overview", link: "/architecture/overview" },
						{ text: "Philosophy", link: "/philosophy" },
						{ text: "Components", link: "/architecture/components" },
						{ text: "Server and client connections", link: "/architecture/client-server-separation" },
						{ text: "Workbench Across Clients", link: "/architecture/workbench-clients" },
						{
							text: "Brain/API Boundary",
							link: "/architecture/brain-api-boundary",
						},
						{
							text: "Harness Contract",
							link: "/architecture/harness-contract",
						},
						{ text: "Security", link: "/architecture/security" },
					],
				},
				{
					text: "Developing Coleo locally",
					items: [
						{ text: "Run from source", link: "/development/run-from-source" },
						{ text: "Work on the CLI and TUI", link: "/development/terminal-client" },
						{ text: "Work on the macOS client", link: "/guides/macos-client" },
						{ text: "Test and build", link: "/development/test-and-build" },
					],
				},
			],
		},
	},
	head: [
		["meta", { name: "theme-color", content: "#071a21" }],
		["link", { rel: "shortcut icon", href: "/favicon.png" }],
		[
			"link",
			{
				rel: "icon",
				type: "image/png",
				href: "/favicon.png",
				sizes: "32x32",
			},
		],
		["meta", { property: "og:type", content: "website" }],
		["meta", { property: "og:site_name", content: "Coleo" }],
		["meta", { property: "og:title", content: "Coleo" }],
		[
			"meta",
			{
				property: "og:description",
				content:
					"Give coding agents a shared project plan. Track task ownership, resolve blockers, and review the results on your own machine.",
			},
		],
		["meta", { property: "og:url", content: "https://coleo.dev/" }],
		[
			"meta",
			{
				property: "og:image",
				content: "https://coleo.dev/social-card.png",
			},
		],
		[
			"meta",
			{
				property: "og:image:alt",
				content: "Coleo social preview card",
			},
		],
		["meta", { property: "og:image:width", content: "1200" }],
		["meta", { property: "og:image:height", content: "630" }],
		["meta", { name: "twitter:card", content: "summary_large_image" }],
		["meta", { name: "twitter:title", content: "Coleo" }],
		[
			"meta",
			{
				name: "twitter:description",
				content:
					"Give coding agents a shared project plan. Track task ownership, resolve blockers, and review the results on your own machine.",
			},
		],
		[
			"meta",
			{
				name: "twitter:image",
				content: "https://coleo.dev/social-card.png",
			},
		],
		// Display, text, and utility faces used across docs and the field-manual homepage.
		[
			"link",
			{
				rel: "preconnect",
				href: "https://fonts.googleapis.com",
			},
		],
		[
			"link",
			{
				rel: "preconnect",
				href: "https://fonts.gstatic.com",
				crossorigin: "",
			},
		],
		[
			"link",
			{
				rel: "stylesheet",
				href: "https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600&family=Inter:wght@300;400;500;600&family=Pathway+Extreme:wght@300;400;500;600;700;800&display=swap",
			},
		],
	],
	vite: {
		plugins: [tailwindcss()],
	},
});
