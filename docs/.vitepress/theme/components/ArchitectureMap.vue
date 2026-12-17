<script setup lang="ts">
import { ref } from "vue";

defineProps<{ hosts?: boolean }>();
const remoteClient = ref(true);
const remoteArms = ref(true);
</script>

<template>
  <figure class="architecture" :class="{ hosts }" :aria-label="hosts ? 'Service placement' : 'Workspace connections'">
    <div v-if="hosts" class="choices" role="group" aria-label="Show on separate machines">
      <label><input v-model="remoteClient" type="checkbox" /> Separate client</label>
      <label><input v-model="remoteArms" type="checkbox" /> Separate Arm Hosts</label>
    </div>

    <div class="part first" :class="{ last: remoteClient }">
      <div v-if="hosts" class="machine-name">
        {{ remoteClient ? 'Your computer' : remoteArms ? 'Server' : 'One computer' }}
      </div>
      <div class="node client">
        <svg viewBox="0 0 32 32" aria-hidden="true">
          <rect x="2" y="5" width="28" height="22" rx="3" />
          <path d="m8 12 4 4-4 4m8 0h7" />
        </svg>
        <div>
          <strong>{{ hosts ? 'Terminal client' : 'Workspace clients' }}</strong>
          <span v-if="hosts" class="command">coleo-client</span>
          <span v-else>CLI, TUI, web or macOS</span>
        </div>
      </div>
    </div>
    <div class="connection" :class="{ part: !remoteClient }">
      <b>HTTP</b> Requests and results
    </div>
    <div class="part" :class="{ first: remoteClient, last: remoteArms }">
      <div v-if="hosts && remoteClient" class="machine-name">Server</div>
      <div class="services">
        <div class="node api">
          <svg viewBox="0 0 32 32" aria-hidden="true">
            <ellipse cx="16" cy="7" rx="12" ry="4" />
            <path d="M4 7v18a12 4 0 0 0 24 0V7M4 16a12 4 0 0 0 24 0" />
          </svg>
          <div>
            <strong>API server</strong>
            <span v-if="hosts" class="command">coleo-server</span>
            <span v-else>Stores tasks and messages</span>
          </div>
        </div>
        <div class="exchange">
          <svg viewBox="0 0 48 14" aria-hidden="true">
            <path d="M2 7h44M8 1 2 7l6 6M40 1l6 6-6 6" />
          </svg>
          HTTP
        </div>
        <div class="node brain">
          <svg viewBox="0 0 32 32" aria-hidden="true">
            <path d="M16 7a5 5 0 0 0-10 0v1a6 6 0 0 0-2 10 6 6 0 0 0 3 7 5 5 0 0 0 9 1V7Z
              M16 7a5 5 0 0 1 10 0v1a6 6 0 0 1 2 10 6 6 0 0 1-3 7 5 5 0 0 1-9 1
              M6 8q5 0 5 5m-7 5q5-2 6 3m16-13q-5 0-5 5m7 5q-5-2-6 3" />
          </svg>
          <div>
            <strong>Brain</strong>
            <span v-if="hosts" class="command">coleo-server brain</span>
            <span v-else>Plans and assigns work</span>
          </div>
        </div>
        <div v-if="hosts" class="broker">NATS broker</div>
      </div>
    </div>
    <div class="connection" :class="{ part: !remoteArms }">
      <b>NATS</b> Commands and status
    </div>
    <div class="part last" :class="{ first: remoteArms }">
      <div v-if="hosts && remoteArms" class="machine-name">Each worker machine</div>
      <div class="node worker">
        <svg viewBox="0 0 32 32" aria-hidden="true">
          <path d="M2 25V8a2 2 0 0 1 2-2h8l4 4h12a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2Z
            m10-10-4 4 4 4m8-8 4 4-4 4" />
        </svg>
        <div>
          <strong>Arm Host</strong>
          <span v-if="hosts" class="command">coleo-agent</span>
          <span v-else>Runs one or more coding agents (arms)</span>
        </div>
        <div class="files">{{ hosts ? 'OpenCode + repository' : 'Project files' }}</div>
      </div>
    </div>
    <figcaption v-if="hosts" aria-live="polite">
      <template v-if="remoteArms">
        {{ remoteClient ? 'Your computer needs API access.' : 'The client runs on the server.' }}
        Each worker uses the API for setup and NATS to receive commands and report status.
      </template>
      <template v-else-if="remoteClient">
        Only the API needs to be reachable from your computer. NATS can stay on the server’s loopback address.
      </template>
      <template v-else>
        All roles share one computer. Both the API and the NATS broker can listen on the loopback address.
      </template>
    </figcaption>
  </figure>
</template>

<style scoped>
.architecture {
  --aqua: #75e4d5;
  --sand: #ffc28e;
  --line: #8ab6cc;
  container-type: inline-size;
  margin: 20px 0;
  padding: clamp(10px, 3%, 22px);
  border: 1px solid #315469;
  border-radius: 12px;
  background: radial-gradient(#183448 0.8px, transparent 1px) 0 0 / 14px 14px, #081e30;
  color: #d4e5ef;
  font: 14px/1.4 var(--font-sans);
}

figcaption {
  margin-top: 16px;
  line-height: 1.55;
}

.choices {
  display: flex;
  flex-wrap: wrap;
  gap: 0 24px;
  margin-bottom: 12px;
}

.choices label {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 36px;
  cursor: pointer;
}

.choices input {
  width: 17px;
  height: 17px;
  accent-color: var(--aqua);
}

.choices input:focus-visible {
  outline: 2px solid white;
  outline-offset: 3px;
}

.hosts .part {
  border-inline: 1px dashed var(--line);
  padding-inline: 12px;
}

.hosts .first {
  border-top: 1px dashed var(--line);
  border-radius: 10px 10px 0 0;
  padding-top: 10px;
}

.hosts .last {
  border-bottom: 1px dashed var(--line);
  border-bottom-left-radius: 10px;
  border-bottom-right-radius: 10px;
  padding-bottom: 12px;
}

.machine-name {
  margin-bottom: 8px;
  font-size: 12px;
  font-weight: 650;
  text-transform: uppercase;
  letter-spacing: 0.1em;
}

.node {
  display: flex;
  gap: 12px;
  align-items: center;
  padding: 14px 18px;
  border-radius: 8px;
  background: #14364b;
  border: 1px solid #42708a;
}

svg {
  flex: none;
  width: 30px;
  fill: none;
  stroke: var(--line);
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.node strong {
  display: block;
  font-size: 17px;
  color: #fff;
}

.command {
  font: 13px/1.4 var(--font-mono);
}

.services {
  display: grid;
  grid-template-columns: 1fr 64px 1fr;
}

.api {
  background: #103e45;
  border-color: var(--aqua);
}

.api svg { stroke: var(--aqua); }
.worker svg { stroke: var(--sand); }
.worker { border-color: var(--sand); }

.files {
  margin-left: auto;
  border-left: 1px solid #42708a;
  padding-left: 14px;
  color: var(--sand);
}

.exchange {
  align-self: center;
  text-align: center;
  font-size: 12px;
}

.exchange svg {
  display: block;
  width: 75%;
  margin: 0 auto 4px;
}

.connection {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 48px;
  font-size: 13px;
}

.connection::before {
  content: '';
  margin-left: calc(25% - 22px);
  width: 12px;
  height: 44px;
  background: var(--line);
  clip-path: polygon(50% 0, 100% 8px, 58% 8px, 58% calc(100% - 8px), 100% calc(100% - 8px),
    50% 100%, 0 calc(100% - 8px), 42% calc(100% - 8px), 42% 8px, 0 8px);
}

.connection b { color: var(--aqua); }

.broker {
  grid-column: 1;
  justify-self: center;
  display: grid;
  justify-items: center;
  color: var(--aqua);
  font-size: 13px;
  font-weight: 600;
}

.broker::before {
  content: '';
  height: 14px;
  border-left: 2px solid var(--line);
  margin-bottom: 2px;
}

@media (max-width: 600px) {
  .architecture { margin-inline: -10px; }
}

@container (max-width: 510px) {
  .services { grid-template-columns: minmax(0, 1fr) 44px minmax(0, 1fr); }
  .node { padding: 10px; gap: 8px; font-size: 13px; }
  .node strong { font-size: 15px; }
  .services .node { flex-direction: column; align-items: flex-start; }
  .node svg { width: 24px; }
  .command { font-size: 12px; overflow-wrap: anywhere; }
  .node > div { min-width: 0; }
  .worker { display: grid; grid-template-columns: auto 1fr; }
  .files { grid-column: 2; margin: 0; padding: 0; border: 0; }
  .connection::before { margin-left: calc(25% - 17px); flex: none; }
  .connection { gap: 5px; font-size: 12px; }
  .hosts .part { padding-inline: 7px; }
}
</style>
