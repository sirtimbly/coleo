<script setup lang="ts">
import { ref } from "vue";

interface ShowcaseView {
  label: string;
  eyebrow: string;
  title: string;
  description: string;
  src: string;
  alt: string;
  width: number;
  height: number;
  contain?: boolean;
}

const showcaseViews: readonly ShowcaseView[] = [
  {
    label: "Plan",
    eyebrow: "Project plan",
    title: "Start with a Markdown file",
    description: "Write the goal and acceptance criteria yourself or ask Coleo to draft a plan. Review the proposed tasks before adding missing work.",
    src: "/screenshots/plan%20editor.png",
    alt: "Coleo Plan and Documents workspace showing the project file tree and canonical plan editor.",
    width: 2504,
    height: 1656,
  },
  {
    label: "Tasks",
    eyebrow: "Task queue",
    title: "See who owns each task",
    description: "Check what’s in progress, what’s blocked, and what’s ready for review. Open a task to read the discussion.",
    src: "/screenshots/tasks%20screen.png",
    alt: "Coleo Tasks workspace showing a burndown chart, status controls, and the generated task grid.",
    width: 2522,
    height: 1890,
  },
  {
    label: "Garden",
    eyebrow: "Agent activity",
    title: "Start another agent",
    description: "Choose the machine and model for each agent. Inspect running agents together in the Garden.",
    src: "/screenshots/arm%20garden.png",
    alt: "Coleo Garden beside the Spawn New Arm panel, showing the Brain and agent forms in the shared environment.",
    width: 2492,
    height: 2292,
  },
  {
    label: "CLI",
    eyebrow: "Automation",
    title: "Operate from any shell",
    description: "Inspect health, manage arms, query tasks, and follow live activity with commands made for local work and automation.",
    src: "/screenshots/coleo-cli.jpg",
    alt: "Coleo command-line interface showing system health, connected arms, tasks, and a live activity stream.",
    width: 1280,
    height: 720,
    contain: true,
  },
  {
    label: "TUI",
    eyebrow: "Terminal workspace",
    title: "Check progress without leaving the terminal",
    description: "Switch between your Inbox, tasks, and dashboard in a full-screen terminal workspace.",
    src: "/screenshots/arm%20tui.png",
    alt: "Coleo terminal interface showing four arms, one selected arm's details, and its live activity stream.",
    width: 2442,
    height: 2434,
    contain: true,
  },
] as const;

const activeShowcase = ref(0);

function selectShowcase(index: number): void {
  activeShowcase.value = index;
}

function moveShowcase(direction: number): void {
  activeShowcase.value = (activeShowcase.value + direction + showcaseViews.length) % showcaseViews.length;
}
</script>

<template>
  <div class="landing-shell landing-shell-simple">
    <a class="landing-skip" href="#main-content">Skip to content</a>
    <div id="waterLayer" class="water-layer" aria-hidden="true"></div>
    <canvas id="raysCanvas" class="rays-layer" aria-hidden="true"></canvas>
    <canvas id="sparklesCanvas" class="sparkles-layer" aria-hidden="true"></canvas>
    <div id="depthControl" class="depth-control">
      <button id="depthIcon" type="button" aria-label="Toggle scene brightness">💡</button>
      <input id="depthSlider" type="range" min="0" max="100" value="70" aria-label="Scene brightness" />
    </div>

    <header class="landing-nav landing-nav-organic">
      <a class="landing-brand" href="/">
        <img src="/coleo-logo.png" alt="" width="600" height="600" />
        <span>Coleo</span>
      </a>
      <nav class="landing-nav-links" aria-label="Primary navigation">
        <a href="#workflow">How it works</a>
        <a href="#observatory">Interfaces</a>
        <a href="/guides/getting-started">Documentation</a>
        <a href="/architecture/overview">Architecture</a>
        <a href="https://github.com/sirtimbly/coleo">GitHub <span aria-hidden="true">↗</span></a>
      </nav>
    </header>

    <main id="main-content">
      <section class="landing-hero landing-hero-organic" aria-labelledby="landing-title">
        <div class="landing-hero-copy">
          <p class="landing-kicker">Self-hosted coding agents</p>
          <h1 id="landing-title">One plan. Multiple agents.</h1>
          <p class="landing-thesis">Give your coding agents a shared task queue.</p>
          <p class="landing-lede">
            Write a Markdown plan in your repository. Coleo turns it into tasks that agents can claim in parallel. See who’s working on what, answer questions in one Inbox, and review the changes in Git.
          </p>
          <div class="landing-actions">
            <a class="landing-action landing-action-primary" href="/guides/getting-started">
              Try it with two agents <span aria-hidden="true">→</span>
            </a>
            <a class="landing-action landing-action-secondary" href="#observatory">
              See the workspace
            </a>
          </div>
        </div>

        <figure class="plan-organism">
          <div class="plan-halo" aria-hidden="true"></div>
          <svg class="organism-currents" viewBox="0 0 520 640" aria-hidden="true">
            <path d="M260 104 C260 146 260 157 260 190" />
            <path d="M220 242 C161 214 105 193 61 146" />
            <path d="M300 241 C363 216 418 194 463 149" />
            <path d="M211 372 C148 398 104 438 68 489" />
            <path d="M309 372 C371 401 419 438 455 489" />
            <path d="M260 422 C260 468 260 493 260 536" />
          </svg>
          <div class="plan-brain">
            <img src="/coleo-pet-v2.png" alt="" width="600" height="600" />
            <span>Brain</span>
          </div>
          <div class="living-plan-sheet">
            <p>Living plan</p>
            <strong>Coordination Server</strong>
            <ul>
              <li><span></span>Maintain Purpose</li>
              <li><span></span>Verify Progress</li>
              <li><span></span>Integrate Discoveries</li>
              <li><span></span>Route Messages</li>
            </ul>
          </div>
          <ul class="arm-signals" aria-label="Signals shared by agent arms">
            <li class="arm-signal arm-signal-one"><span>Arm 01</span> Claim Task</li>
            <li class="arm-signal arm-signal-two"><span>Arm 02</span> Review Work</li>
            <li class="arm-signal arm-signal-three"><span>Arm 03</span> Report Problem</li>
            <li class="arm-signal arm-signal-four"><span>Arm 04</span> Update Plans</li>
          </ul>
          <div class="human-altitude"><strong>Human:</strong> Write & Review</div>
        </figure>
      </section>

      <section id="workflow" class="quick-start workflow-section" aria-labelledby="workflow-title">
        <div class="workflow-intro">
          <h2 id="workflow-title">How do two agents share a project?</h2>
          <p>Suppose you’re building a tool that totals expenses. One agent can write the program while another prepares sample data and expected results. Both work from the same plan, so you can check their work against one example.</p>
          <a class="text-link" href="/guides/task-workflow">See the complete task workflow <span aria-hidden="true">→</span></a>
        </div>
        <svg class="workflow-current" viewBox="0 0 1000 180" preserveAspectRatio="none" aria-hidden="true">
          <path d="M45 94 C155 22 247 27 327 91 S504 160 585 94 S756 20 955 91" />
        </svg>
        <ol class="workflow-steps">
          <li>
            <span class="workflow-marker">1</span>
            <div><h3>Write the plan</h3><p>Describe the command, the input format, and the output you expect.</p></div>
          </li>
          <li>
            <span class="workflow-marker">2</span>
            <div><h3>Check the queue</h3><p>Coleo’s coordinator, the Brain, checks the plan for missing decisions and prepares tasks.</p></div>
          </li>
          <li>
            <span class="workflow-marker">3</span>
            <div><h3>Start two agents</h3><p>Each coding agent, called an arm, can claim an available task. The queue shows its owner and progress.</p></div>
          </li>
          <li>
            <span class="workflow-marker">4</span>
            <div><h3>Review the result</h3><p>Answer blockers in the Inbox. Run the tool against the sample and compare the totals.</p></div>
          </li>
        </ol>
      </section>

      <section id="observatory" class="product-observatory" aria-labelledby="observatory-title">
        <div class="observatory-intro">
          <p class="section-label">The Observatory</p>
          <h2 id="observatory-title">See the plan, the queue, and the agents.</h2>
          <p>Explore the browser workspace below. You can also check the same project from your terminal or use the CLI in scripts.</p>
        </div>

        <div
          class="showcase-carousel"
          role="region"
          aria-roledescription="carousel"
          aria-label="Coleo interfaces"
          tabindex="0"
          @keydown.left.prevent="moveShowcase(-1)"
          @keydown.right.prevent="moveShowcase(1)"
        >
          <div class="showcase-stage">
            <figure
              v-for="(view, index) in showcaseViews"
              :id="`showcase-slide-${index}`"
              :key="view.src"
              class="showcase-slide"
              :class="{ 'is-active': activeShowcase === index }"
              :aria-hidden="activeShowcase !== index"
            >
              <img
                :src="view.src"
                :alt="view.alt"
                :class="{ 'is-contained': view.contain }"
                :width="view.width"
                :height="view.height"
                :loading="index === 0 ? 'eager' : 'lazy'"
                decoding="async"
              />
            </figure>
            <span class="showcase-feed-label" aria-hidden="true">
              Observatory current · {{ String(activeShowcase + 1).padStart(2, "0") }} / {{ String(showcaseViews.length).padStart(2, "0") }}
            </span>
          </div>

          <div class="showcase-caption" aria-live="polite">
            <div>
              <span>{{ showcaseViews[activeShowcase].eyebrow }}</span>
              <h3>{{ showcaseViews[activeShowcase].title }}</h3>
            </div>
            <p>{{ showcaseViews[activeShowcase].description }}</p>
          </div>

          <div class="showcase-controls">
            <button type="button" aria-label="Show previous interface" @click="moveShowcase(-1)">←</button>
            <div aria-label="Choose an interface">
              <button
                v-for="(view, index) in showcaseViews"
                :key="view.label"
                type="button"
                :class="{ 'is-active': activeShowcase === index }"
                :aria-pressed="activeShowcase === index"
                :aria-controls="`showcase-slide-${index}`"
                @click="selectShowcase(index)"
              >
                <span>{{ String(index + 1).padStart(2, "0") }}</span>
                {{ view.label }}
              </button>
            </div>
            <button type="button" aria-label="Show next interface" @click="moveShowcase(1)">→</button>
          </div>
        </div>
      </section>

      <section class="docs-routes docs-routes-organic" aria-labelledby="docs-routes-title">
        <div class="docs-routes-head">
          <div>
            <p class="section-label">Documentation</p>
            <h2 id="docs-routes-title">Try Coleo on one machine.</h2>
          </div>
          <p>Start with a small project you can verify yourself. Once you’ve seen the workflow, bring your own plan or connect another machine.</p>
        </div>

        <nav class="docs-depth-map" aria-label="Documentation paths">
          <svg viewBox="0 0 600 540" preserveAspectRatio="none" aria-hidden="true">
            <path d="M42 16 C58 112 28 179 91 265 S159 394 233 524" />
          </svg>
          <a class="depth-route depth-route-one" href="/guides/getting-started">
            <span class="depth-route-level">Begin</span>
            <span class="depth-route-copy"><strong>Try it with two agents</strong><small>Build and check an expense tracker in a new repository.</small></span>
            <span class="depth-route-arrow" aria-hidden="true">↗</span>
          </a>
          <a class="depth-route depth-route-two" href="/guides/how-planning-works">
            <span class="depth-route-level">Plan</span>
            <span class="depth-route-copy"><strong>Write your own plan</strong><small>Turn a goal into tasks and revise the queue as your project changes.</small></span>
            <span class="depth-route-arrow" aria-hidden="true">↗</span>
          </a>
          <a class="depth-route depth-route-three" href="/guides/inbox">
            <span class="depth-route-level">Review</span>
            <span class="depth-route-copy"><strong>Respond to an agent</strong><small>Resolve a blocker or review a request for approval.</small></span>
            <span class="depth-route-arrow" aria-hidden="true">↗</span>
          </a>
          <a class="depth-route depth-route-four" href="/architecture/overview">
            <span class="depth-route-level">System</span>
            <span class="depth-route-copy"><strong>Architecture</strong><small>Trace the API, event stream, state, harnesses, and Observatory.</small></span>
            <span class="depth-route-arrow" aria-hidden="true">↗</span>
          </a>
        </nav>
      </section>
    </main>

    <footer class="landing-footer landing-footer-organic">
      <p>One project plan for your coding agents.</p>
      <div>
        <a href="https://coleo.app">Hosted</a>
        <a href="/licensing">License</a>
        <a href="https://github.com/sirtimbly/coleo">Source</a>
      </div>
    </footer>
  </div>
</template>
