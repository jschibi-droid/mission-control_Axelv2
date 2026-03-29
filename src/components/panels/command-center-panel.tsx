'use client'

import { useState, useEffect, useCallback, useMemo } from 'react'
import ReactFlow, {
  type Node,
  type Edge,
  Background,
  Controls,
  useNodesState,
  useEdgesState,
  BackgroundVariant,
  Handle,
  Position,
  type NodeProps,
} from 'reactflow'
import 'reactflow/dist/style.css'
import { useMissionControl, type Agent, type Activity } from '@/store'

// ─── Palette ────────────────────────────────────────────────────────────────

const STATUS_COLOR: Record<string, string> = {
  busy:    '#f9e2af',   // Catppuccin yellow
  idle:    '#a6e3a1',   // Catppuccin green
  error:   '#f38ba8',   // Catppuccin red
  offline: '#45475a',   // Catppuccin surface1
}

const STATUS_GLOW: Record<string, string> = {
  busy:    '0 0 14px rgba(249,226,175,0.35)',
  idle:    '0 0 14px rgba(166,227,161,0.3)',
  error:   '0 0 14px rgba(243,139,168,0.4)',
  offline: 'none',
}

const STATUS_LABEL: Record<string, string> = {
  busy:    'Active',
  idle:    'Standby',
  error:   'Alert',
  offline: 'Offline',
}

function hashColor(name: string): string {
  let h = 0
  for (let i = 0; i < name.length; i++) h = name.charCodeAt(i) + ((h << 5) - h)
  const palette = [
    '#cba6f7','#89b4fa','#94e2d5','#a6e3a1','#f9e2af',
    '#fab387','#f5c2e7','#74c7ec','#89dceb','#eba0ac',
  ]
  return palette[Math.abs(h) % palette.length]
}

function getInitials(name: string): string {
  return name.split(/[\s_\-]+/).filter(Boolean).map(w => w[0]).join('').toUpperCase().slice(0, 2)
}

function formatLastSeen(ts?: number): string {
  if (!ts) return 'Never'
  const m = Math.floor((Date.now() / 1000 - ts) / 60)
  if (m < 1) return 'Just now'
  if (m < 60) return `${m}m ago`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h ago`
  return `${Math.floor(h / 24)}d ago`
}

function formatActivityTime(ts: number): string {
  const m = Math.floor((Date.now() / 1000 - ts) / 60)
  if (m < 1) return 'just now'
  if (m < 60) return `${m}m ago`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h ago`
  return `${Math.floor(h / 24)}d ago`
}

// ─── Types ───────────────────────────────────────────────────────────────────

type ViewMode = 'map' | 'grid' | 'feed'

interface AgentNodeData {
  agent: Agent
  isOrchestrator?: boolean
  onSelect: (agent: Agent) => void
}

// ─── React Flow: Custom Agent Node ───────────────────────────────────────────

function AgentNode({ data }: NodeProps<AgentNodeData>) {
  const { agent, isOrchestrator, onSelect } = data
  const color = hashColor(agent.name)
  const statusColor = STATUS_COLOR[agent.status] ?? STATUS_COLOR.offline
  const glow = STATUS_GLOW[agent.status] ?? 'none'

  return (
    <div
      onClick={() => onSelect(agent)}
      className="cursor-pointer"
      style={{
        background: isOrchestrator
          ? 'linear-gradient(135deg, #1e1e2e 0%, #181825 100%)'
          : 'rgba(30,30,46,0.92)',
        border: `1px solid ${isOrchestrator ? color : 'rgba(69,71,90,0.6)'}`,
        borderRadius: isOrchestrator ? 12 : 10,
        padding: isOrchestrator ? '14px 18px' : '10px 14px',
        minWidth: isOrchestrator ? 200 : 160,
        maxWidth: 240,
        boxShadow: isOrchestrator
          ? `0 0 24px ${color}44, 0 4px 24px rgba(0,0,0,0.4), inset 0 1px 0 rgba(255,255,255,0.05)`
          : `${glow}, 0 2px 12px rgba(0,0,0,0.3)`,
        backdropFilter: 'blur(12px)',
        transition: 'box-shadow 0.2s',
        position: 'relative',
      }}
    >
      <Handle type="target" position={Position.Top} style={{ opacity: 0, pointerEvents: 'none' }} />
      <Handle type="source" position={Position.Bottom} style={{ opacity: 0, pointerEvents: 'none' }} />

      {/* Header row */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
        {/* Avatar */}
        <div style={{
          width: isOrchestrator ? 36 : 30,
          height: isOrchestrator ? 36 : 30,
          borderRadius: '50%',
          background: color,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: isOrchestrator ? 13 : 11,
          fontWeight: 700,
          color: '#11111b',
          flexShrink: 0,
          fontFamily: 'monospace',
        }}>
          {getInitials(agent.name)}
        </div>

        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{
            fontSize: isOrchestrator ? 13 : 12,
            fontWeight: 600,
            color: '#cdd6f4',
            fontFamily: 'monospace',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}>
            {agent.name}
          </div>
          {isOrchestrator && (
            <div style={{ fontSize: 10, color: '#6c7086', fontFamily: 'monospace', marginTop: 1 }}>
              Orchestrator
            </div>
          )}
        </div>

        {/* Status dot */}
        <div style={{
          width: 7,
          height: 7,
          borderRadius: '50%',
          background: statusColor,
          flexShrink: 0,
          boxShadow: glow !== 'none' ? `0 0 6px ${statusColor}` : 'none',
        }} />
      </div>

      {/* Role */}
      {agent.role && (
        <div style={{
          fontSize: 10,
          color: '#585b70',
          fontFamily: 'monospace',
          marginBottom: 8,
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
        }}>
          {agent.role}
        </div>
      )}

      {/* Badges */}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {/* Status */}
        <span style={{
          fontSize: 9,
          fontFamily: 'monospace',
          color: statusColor,
          background: `${statusColor}18`,
          border: `1px solid ${statusColor}30`,
          borderRadius: 4,
          padding: '1px 5px',
        }}>
          {STATUS_LABEL[agent.status]}
        </span>

        {/* Tasks */}
        {agent.taskStats && agent.taskStats.in_progress > 0 && (
          <span style={{
            fontSize: 9,
            fontFamily: 'monospace',
            color: '#89b4fa',
            background: 'rgba(137,180,250,0.12)',
            border: '1px solid rgba(137,180,250,0.25)',
            borderRadius: 4,
            padding: '1px 5px',
          }}>
            {agent.taskStats.in_progress} tasks
          </span>
        )}

        {/* Last seen */}
        <span style={{
          fontSize: 9,
          fontFamily: 'monospace',
          color: '#45475a',
          padding: '1px 0',
        }}>
          {formatLastSeen(agent.last_seen)}
        </span>
      </div>
    </div>
  )
}

const NODE_TYPES = { agentNode: AgentNode }

// ─── Layout helpers ─────────────────────────────────────────────────────────

function buildOrgLayout(agents: Agent[], onSelect: (a: Agent) => void): { nodes: Node[]; edges: Edge[] } {
  if (!agents.length) return { nodes: [], edges: [] }

  // Heuristic: orchestrator = first registered agent, or one named "Axel"/"main"/"orchestrator"
  const orchIdx = agents.findIndex(a =>
    /axel|orchestrat|main|control/i.test(a.name) || a.role?.toLowerCase().includes('orchestrat')
  )
  const orchestrator = agents[orchIdx] ?? agents[0]
  const rest = agents.filter(a => a.id !== orchestrator.id)

  const nodes: Node[] = []
  const edges: Edge[] = []

  // Orchestrator at top-center
  const orchId = `agent-${orchestrator.id}`
  nodes.push({
    id: orchId,
    type: 'agentNode',
    position: { x: 0, y: 0 },
    data: { agent: orchestrator, isOrchestrator: true, onSelect } as AgentNodeData,
  })

  // Tier 1 — agents with specific roles spread across second row
  const TIER1_ROLES = /research|app.delivery|website|automation|content|creative|ops|architect|dev/i
  const tier1 = rest.filter(a => TIER1_ROLES.test(a.role || '') || TIER1_ROLES.test(a.name))
  const tier2 = rest.filter(a => !tier1.includes(a))

  const CARD_W = 200
  const COL_GAP = 40
  const ROW_GAP = 120

  // Lay out tier1
  const t1Total = tier1.length
  const t1StartX = -(t1Total - 1) * (CARD_W + COL_GAP) / 2
  tier1.forEach((agent, i) => {
    const nodeId = `agent-${agent.id}`
    nodes.push({
      id: nodeId,
      type: 'agentNode',
      position: { x: t1StartX + i * (CARD_W + COL_GAP), y: ROW_GAP + 160 },
      data: { agent, onSelect } as AgentNodeData,
    })
    edges.push({
      id: `e-${orchId}-${nodeId}`,
      source: orchId,
      target: nodeId,
      style: { stroke: '#313244', strokeWidth: 1.5 },
      animated: agent.status === 'busy',
    })
  })

  // Lay out tier2 under tier1 (or directly under orchestrator)
  const t2Total = tier2.length
  if (t2Total > 0) {
    const t2StartX = -(t2Total - 1) * (CARD_W + COL_GAP) / 2
    tier2.forEach((agent, i) => {
      const nodeId = `agent-${agent.id}`
      const parentNodeId = tier1[i % Math.max(tier1.length, 1)]
        ? `agent-${tier1[i % tier1.length]?.id}`
        : orchId
      nodes.push({
        id: nodeId,
        type: 'agentNode',
        position: { x: t2StartX + i * (CARD_W + COL_GAP), y: ROW_GAP + 320 },
        data: { agent, onSelect } as AgentNodeData,
      })
      edges.push({
        id: `e-${parentNodeId}-${nodeId}`,
        source: parentNodeId,
        target: nodeId,
        style: { stroke: '#1e1e2e', strokeWidth: 1 },
        animated: agent.status === 'busy',
      })
    })
  }

  return { nodes, edges }
}

// ─── Agent Detail Drawer ─────────────────────────────────────────────────────

function AgentDrawer({ agent, onClose }: { agent: Agent; onClose: () => void }) {
  const color = hashColor(agent.name)
  const statusColor = STATUS_COLOR[agent.status] ?? STATUS_COLOR.offline

  return (
    <div
      style={{
        position: 'absolute',
        top: 0,
        right: 0,
        height: '100%',
        width: 320,
        background: 'rgba(17,17,27,0.97)',
        backdropFilter: 'blur(20px)',
        borderLeft: '1px solid rgba(69,71,90,0.5)',
        zIndex: 20,
        display: 'flex',
        flexDirection: 'column',
        boxShadow: '-8px 0 32px rgba(0,0,0,0.5)',
      }}
    >
      {/* Header */}
      <div style={{
        padding: '20px 20px 16px',
        borderBottom: '1px solid rgba(69,71,90,0.4)',
        display: 'flex',
        alignItems: 'center',
        gap: 12,
      }}>
        <div style={{
          width: 44,
          height: 44,
          borderRadius: '50%',
          background: color,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: 16,
          fontWeight: 700,
          color: '#11111b',
          flexShrink: 0,
          fontFamily: 'monospace',
          boxShadow: `0 0 16px ${color}44`,
        }}>
          {getInitials(agent.name)}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 15, fontWeight: 600, color: '#cdd6f4', fontFamily: 'monospace' }}>
            {agent.name}
          </div>
          <div style={{ fontSize: 11, color: '#6c7086', fontFamily: 'monospace', marginTop: 2 }}>
            {agent.role || 'Agent'}
          </div>
        </div>
        <button
          onClick={onClose}
          style={{
            background: 'none',
            border: 'none',
            color: '#45475a',
            cursor: 'pointer',
            fontSize: 18,
            paddingBottom: 2,
            lineHeight: 1,
          }}
        >
          ×
        </button>
      </div>

      {/* Status row */}
      <div style={{ padding: '14px 20px', borderBottom: '1px solid rgba(69,71,90,0.3)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div style={{
            width: 8,
            height: 8,
            borderRadius: '50%',
            background: statusColor,
            boxShadow: `0 0 6px ${statusColor}`,
          }} />
          <span style={{ fontSize: 11, fontFamily: 'monospace', color: statusColor }}>
            {STATUS_LABEL[agent.status]}
          </span>
          <span style={{ fontSize: 11, fontFamily: 'monospace', color: '#45475a', marginLeft: 'auto' }}>
            {formatLastSeen(agent.last_seen)}
          </span>
        </div>
        {agent.last_activity && (
          <div style={{
            fontSize: 10,
            fontFamily: 'monospace',
            color: '#585b70',
            marginTop: 8,
            lineHeight: 1.5,
            wordBreak: 'break-word',
          }}>
            {agent.last_activity}
          </div>
        )}
      </div>

      {/* Task stats */}
      {agent.taskStats && (
        <div style={{ padding: '14px 20px', borderBottom: '1px solid rgba(69,71,90,0.3)' }}>
          <div style={{ fontSize: 10, fontFamily: 'monospace', color: '#45475a', marginBottom: 10, textTransform: 'uppercase', letterSpacing: 1 }}>
            Tasks
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
            {[
              { label: 'Active', value: agent.taskStats.in_progress, color: '#f9e2af' },
              { label: 'Review', value: agent.taskStats.quality_review, color: '#cba6f7' },
              { label: 'Done', value: agent.taskStats.done, color: '#a6e3a1' },
            ].map(({ label, value, color: c }) => (
              <div key={label} style={{
                background: 'rgba(30,30,46,0.6)',
                border: '1px solid rgba(69,71,90,0.3)',
                borderRadius: 8,
                padding: '8px 6px',
                textAlign: 'center',
              }}>
                <div style={{ fontSize: 18, fontWeight: 700, color: c, fontFamily: 'monospace' }}>{value}</div>
                <div style={{ fontSize: 9, color: '#45475a', fontFamily: 'monospace', marginTop: 2 }}>{label}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Session key */}
      {agent.session_key && (
        <div style={{ padding: '12px 20px', borderBottom: '1px solid rgba(69,71,90,0.3)' }}>
          <div style={{ fontSize: 10, fontFamily: 'monospace', color: '#45475a', marginBottom: 6, textTransform: 'uppercase', letterSpacing: 1 }}>
            Session
          </div>
          <div style={{ fontSize: 10, fontFamily: 'monospace', color: '#6c7086', wordBreak: 'break-all' }}>
            {agent.session_key}
          </div>
        </div>
      )}

      {/* SOUL preview */}
      {agent.soul_content && (
        <div style={{ padding: '12px 20px', flex: 1, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
          <div style={{ fontSize: 10, fontFamily: 'monospace', color: '#45475a', marginBottom: 8, textTransform: 'uppercase', letterSpacing: 1 }}>
            Soul
          </div>
          <div style={{
            fontSize: 10,
            fontFamily: 'monospace',
            color: '#585b70',
            lineHeight: 1.6,
            overflow: 'auto',
            flex: 1,
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-word',
          }}>
            {agent.soul_content.slice(0, 600)}{agent.soul_content.length > 600 ? '…' : ''}
          </div>
        </div>
      )}
    </div>
  )
}

// ─── Org Map View ─────────────────────────────────────────────────────────────

function OrgMapView({ agents, onSelectAgent }: { agents: Agent[]; onSelectAgent: (a: Agent) => void }) {
  const { nodes: initNodes, edges: initEdges } = useMemo(
    () => buildOrgLayout(agents, onSelectAgent),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [agents.map(a => `${a.id}:${a.status}`).join(',')]
  )

  const [nodes, , onNodesChange] = useNodesState(initNodes)
  const [edges, , onEdgesChange] = useEdgesState(initEdges)

  // Re-sync when agent pool changes
  useEffect(() => {
    const { nodes: n, edges: e } = buildOrgLayout(agents, onSelectAgent)
    onNodesChange(n.map(node => ({ type: 'reset' as const, item: node })))
    onEdgesChange(e.map(edge => ({ type: 'reset' as const, item: edge })))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initNodes.length, initEdges.length])

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={NODE_TYPES}
      onNodesChange={onNodesChange}
      onEdgesChange={onEdgesChange}
      fitView
      fitViewOptions={{ padding: 0.2 }}
      minZoom={0.3}
      maxZoom={2}
      proOptions={{ hideAttribution: true }}
      style={{ background: 'transparent' }}
    >
      <Background
        variant={BackgroundVariant.Dots}
        gap={28}
        size={1}
        color="rgba(69,71,90,0.3)"
      />
      <Controls
        style={{
          background: 'rgba(30,30,46,0.8)',
          border: '1px solid rgba(69,71,90,0.4)',
          borderRadius: 8,
          backdropFilter: 'blur(12px)',
        }}
      />
    </ReactFlow>
  )
}

// ─── Grid View ────────────────────────────────────────────────────────────────

function GridView({ agents, onSelectAgent }: { agents: Agent[]; onSelectAgent: (a: Agent) => void }) {
  const sorted = useMemo(() => {
    const order = { error: 0, busy: 1, idle: 2, offline: 3 }
    return [...agents].sort((a, b) => (order[a.status] ?? 9) - (order[b.status] ?? 9))
  }, [agents])

  return (
    <div style={{
      height: '100%',
      overflowY: 'auto',
      padding: '24px',
      display: 'grid',
      gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
      gap: 16,
      alignContent: 'start',
    }}>
      {sorted.map(agent => {
        const color = hashColor(agent.name)
        const statusColor = STATUS_COLOR[agent.status] ?? STATUS_COLOR.offline
        const glow = STATUS_GLOW[agent.status] ?? 'none'
        return (
          <div
            key={agent.id}
            onClick={() => onSelectAgent(agent)}
            style={{
              background: 'rgba(30,30,46,0.85)',
              border: '1px solid rgba(69,71,90,0.5)',
              borderRadius: 12,
              padding: '16px',
              cursor: 'pointer',
              transition: 'all 0.18s',
              boxShadow: `${glow}, 0 2px 12px rgba(0,0,0,0.25)`,
            }}
            onMouseEnter={e => (e.currentTarget.style.borderColor = `${color}60`)}
            onMouseLeave={e => (e.currentTarget.style.borderColor = 'rgba(69,71,90,0.5)')}
          >
            {/* Header */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
              <div style={{
                width: 34,
                height: 34,
                borderRadius: '50%',
                background: color,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 12,
                fontWeight: 700,
                color: '#11111b',
                flexShrink: 0,
                fontFamily: 'monospace',
              }}>
                {getInitials(agent.name)}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{
                  fontSize: 13,
                  fontWeight: 600,
                  color: '#cdd6f4',
                  fontFamily: 'monospace',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}>
                  {agent.name}
                </div>
                <div style={{ fontSize: 10, color: '#6c7086', fontFamily: 'monospace', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {agent.role || 'Agent'}
                </div>
              </div>
              <div style={{
                width: 7,
                height: 7,
                borderRadius: '50%',
                background: statusColor,
                boxShadow: glow !== 'none' ? `0 0 6px ${statusColor}` : 'none',
                flexShrink: 0,
              }} />
            </div>

            {/* Stats */}
            {agent.taskStats ? (
              <div style={{ display: 'flex', gap: 12, marginBottom: 10 }}>
                <div style={{ textAlign: 'center', flex: 1 }}>
                  <div style={{ fontSize: 16, fontWeight: 700, color: '#f9e2af', fontFamily: 'monospace' }}>
                    {agent.taskStats.in_progress}
                  </div>
                  <div style={{ fontSize: 9, color: '#45475a', fontFamily: 'monospace' }}>active</div>
                </div>
                <div style={{ textAlign: 'center', flex: 1 }}>
                  <div style={{ fontSize: 16, fontWeight: 700, color: '#a6e3a1', fontFamily: 'monospace' }}>
                    {agent.taskStats.done}
                  </div>
                  <div style={{ fontSize: 9, color: '#45475a', fontFamily: 'monospace' }}>done</div>
                </div>
                <div style={{ textAlign: 'center', flex: 1 }}>
                  <div style={{ fontSize: 16, fontWeight: 700, color: '#cdd6f4', fontFamily: 'monospace' }}>
                    {agent.taskStats.total}
                  </div>
                  <div style={{ fontSize: 9, color: '#45475a', fontFamily: 'monospace' }}>total</div>
                </div>
              </div>
            ) : (
              <div style={{ height: 36 }} />
            )}

            {/* Footer */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{
                fontSize: 9,
                fontFamily: 'monospace',
                color: statusColor,
                background: `${statusColor}18`,
                border: `1px solid ${statusColor}30`,
                borderRadius: 4,
                padding: '2px 6px',
              }}>
                {STATUS_LABEL[agent.status]}
              </span>
              <span style={{ fontSize: 9, fontFamily: 'monospace', color: '#45475a' }}>
                {formatLastSeen(agent.last_seen)}
              </span>
            </div>
          </div>
        )
      })}
    </div>
  )
}

// ─── Feed View ────────────────────────────────────────────────────────────────

function FeedView({ activities }: { activities: Activity[] }) {
  const TYPE_COLOR: Record<string, string> = {
    task_created:    '#89b4fa',
    task_updated:    '#cba6f7',
    task_completed:  '#a6e3a1',
    agent_status:    '#f9e2af',
    agent_activity:  '#fab387',
    comment:         '#74c7ec',
    default:         '#45475a',
  }

  const getTypeIcon = (type: string) => {
    if (type.includes('created')) return '+'
    if (type.includes('completed') || type.includes('done')) return '✓'
    if (type.includes('error') || type.includes('fail')) return '!'
    if (type.includes('comment')) return '•'
    if (type.includes('agent')) return '◎'
    return '·'
  }

  if (!activities.length) {
    return (
      <div style={{
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
      }}>
        <span style={{ fontSize: 32 }}>◎</span>
        <div style={{ fontSize: 13, fontFamily: 'monospace', color: '#45475a' }}>No recent activity</div>
      </div>
    )
  }

  return (
    <div style={{ height: '100%', overflowY: 'auto', padding: '16px 24px' }}>
      <div style={{ maxWidth: 640, margin: '0 auto' }}>
        {activities.map((act, i) => {
          const color = TYPE_COLOR[act.type] ?? TYPE_COLOR.default
          return (
            <div
              key={act.id ?? i}
              style={{
                display: 'flex',
                gap: 14,
                paddingBottom: 16,
                marginBottom: 16,
                borderBottom: '1px solid rgba(69,71,90,0.2)',
              }}
            >
              {/* Icon column */}
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', flexShrink: 0 }}>
                <div style={{
                  width: 28,
                  height: 28,
                  borderRadius: '50%',
                  background: `${color}18`,
                  border: `1px solid ${color}40`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 11,
                  fontFamily: 'monospace',
                  color,
                }}>
                  {getTypeIcon(act.type)}
                </div>
                {i < activities.length - 1 && (
                  <div style={{ width: 1, flex: 1, background: 'rgba(69,71,90,0.25)', marginTop: 4 }} />
                )}
              </div>

              {/* Content */}
              <div style={{ flex: 1, minWidth: 0, paddingTop: 4 }}>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 4, flexWrap: 'wrap' }}>
                  <span style={{
                    fontSize: 11,
                    fontFamily: 'monospace',
                    color: hashColor(act.actor),
                    fontWeight: 600,
                  }}>
                    {act.actor}
                  </span>
                  <span style={{ fontSize: 10, fontFamily: 'monospace', color: '#45475a' }}>
                    {formatActivityTime(act.created_at)}
                  </span>
                </div>
                <div style={{
                  fontSize: 12,
                  fontFamily: 'monospace',
                  color: '#9399b2',
                  lineHeight: 1.5,
                  wordBreak: 'break-word',
                }}>
                  {act.description}
                </div>
                {act.entity?.title && (
                  <div style={{
                    fontSize: 10,
                    fontFamily: 'monospace',
                    color: color,
                    marginTop: 4,
                    background: `${color}10`,
                    border: `1px solid ${color}25`,
                    borderRadius: 4,
                    padding: '2px 6px',
                    display: 'inline-block',
                  }}>
                    {act.entity.title}
                  </div>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ─── Status Rail ─────────────────────────────────────────────────────────────

function StatusRail({ agents, sseConnected }: { agents: Agent[]; sseConnected: boolean }) {
  const counts = useMemo(() => {
    const c = { busy: 0, idle: 0, error: 0, offline: 0 }
    for (const a of agents) c[a.status] = (c[a.status] ?? 0) + 1
    return c
  }, [agents])

  const healthy = counts.idle + counts.busy
  const total = agents.length

  return (
    <div style={{
      display: 'flex',
      alignItems: 'center',
      gap: 16,
      padding: '6px 14px',
      background: 'rgba(17,17,27,0.8)',
      backdropFilter: 'blur(12px)',
      border: '1px solid rgba(69,71,90,0.4)',
      borderRadius: 8,
      fontSize: 11,
      fontFamily: 'monospace',
    }}>
      <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
        <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#a6e3a1', display: 'inline-block', boxShadow: '0 0 5px #a6e3a1' }} />
        <span style={{ color: '#a6e3a1' }}>{healthy}</span>
        <span style={{ color: '#45475a' }}>online</span>
      </span>
      {counts.error > 0 && (
        <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
          <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#f38ba8', display: 'inline-block', boxShadow: '0 0 5px #f38ba8' }} />
          <span style={{ color: '#f38ba8' }}>{counts.error}</span>
          <span style={{ color: '#45475a' }}>error</span>
        </span>
      )}
      {counts.offline > 0 && (
        <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
          <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#45475a', display: 'inline-block' }} />
          <span style={{ color: '#6c7086' }}>{counts.offline}</span>
          <span style={{ color: '#45475a' }}>offline</span>
        </span>
      )}
      <span style={{ color: '#313244', margin: '0 2px' }}>·</span>
      <span style={{ color: '#45475a' }}>{total} agents</span>
      <span
        title={sseConnected ? 'Live (SSE)' : 'Polling'}
        style={{ display: 'flex', alignItems: 'center', gap: 4, marginLeft: 4 }}
      >
        <span style={{
          width: 5,
          height: 5,
          borderRadius: '50%',
          background: sseConnected ? '#a6e3a1' : '#45475a',
          display: 'inline-block',
          boxShadow: sseConnected ? '0 0 5px #a6e3a1' : 'none',
        }} />
        <span style={{ fontSize: 9, color: sseConnected ? '#a6e3a1' : '#45475a' }}>
          {sseConnected ? 'live' : 'poll'}
        </span>
      </span>
    </div>
  )
}

// ─── Main Component ───────────────────────────────────────────────────────────

export function CommandCenterPanel() {
  const { agents: storeAgents } = useMissionControl()

  const [viewMode, setViewMode] = useState<ViewMode>('map')
  const [selectedAgent, setSelectedAgent] = useState<Agent | null>(null)
  const [agents, setAgents] = useState<Agent[]>([])
  const [activities, setActivities] = useState<Activity[]>([])
  const [loading, setLoading] = useState(true)
  const [lastRefresh, setLastRefresh] = useState(0)
  const [sseConnected, setSseConnected] = useState(false)

  // Initial REST fetch for full state snapshot
  const fetchData = useCallback(async () => {
    try {
      const [agentRes, actRes] = await Promise.all([
        fetch('/api/agents'),
        fetch('/api/activities?limit=60'),
      ])
      if (agentRes.ok) {
        const d = await agentRes.json()
        setAgents(d.agents ?? [])
      }
      if (actRes.ok) {
        const d = await actRes.json()
        setActivities(d.activities ?? d ?? [])
      }
    } catch { /* ignore */ } finally {
      setLoading(false)
      setLastRefresh(Date.now())
    }
  }, [])

  // SSE: real-time patches from /api/events
  useEffect(() => {
    const es = new EventSource('/api/events')

    es.onopen = () => setSseConnected(true)
    es.onerror = () => setSseConnected(false)

    es.onmessage = (e) => {
      try {
        const event = JSON.parse(e.data) as { type: string; data: any; timestamp: number }
        const { type, data } = event

        if (type === 'agent.updated' || type === 'agent.status_changed' || type === 'agent.synced') {
          if (!data?.id) return
          setAgents(prev => {
            const idx = prev.findIndex(a => a.id === data.id)
            if (idx === -1) return prev          // unknown agent — keepalive poll will add it
            const updated = [...prev]
            updated[idx] = { ...updated[idx], ...data }
            return updated
          })
          setLastRefresh(Date.now())
        }

        if (type === 'agent.created') {
          if (!data?.id) return
          setAgents(prev => prev.some(a => a.id === data.id) ? prev : [data, ...prev])
        }

        if (type === 'agent.deleted') {
          if (!data?.id) return
          setAgents(prev => prev.filter(a => a.id !== data.id))
        }

        if (type === 'activity.created') {
          if (!data) return
          setActivities(prev => [data, ...prev].slice(0, 60))
          setLastRefresh(Date.now())
        }
      } catch { /* malformed event */ }
    }

    return () => es.close()
  }, [])

  // Keepalive poll every 60s (catches agents SSE might miss, e.g. external status changes)
  const displayAgents = agents.length > 0 ? agents : (storeAgents ?? [])

  useEffect(() => { fetchData() }, [fetchData])
  useEffect(() => {
    const id = setInterval(fetchData, 60_000)
    return () => clearInterval(id)
  }, [fetchData])

  const VIEW_TABS: { id: ViewMode; label: string }[] = [
    { id: 'map', label: 'Org Map' },
    { id: 'grid', label: 'Grid' },
    { id: 'feed', label: 'Feed' },
  ]

  return (
    <div style={{
      height: '100%',
      width: '100%',
      background: 'radial-gradient(circle at 20% 10%, rgba(203,166,247,0.06) 0%, rgba(17,17,27,1) 50%)',
      display: 'flex',
      flexDirection: 'column',
      position: 'relative',
      overflow: 'hidden',
    }}>
      {/* Top bar */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        padding: '10px 16px',
        borderBottom: '1px solid rgba(69,71,90,0.3)',
        background: 'rgba(17,17,27,0.7)',
        backdropFilter: 'blur(12px)',
        zIndex: 10,
        flexShrink: 0,
      }}>
        {/* View toggle */}
        <div style={{
          display: 'flex',
          background: 'rgba(30,30,46,0.8)',
          border: '1px solid rgba(69,71,90,0.5)',
          borderRadius: 8,
          overflow: 'hidden',
        }}>
          {VIEW_TABS.map(tab => (
            <button
              key={tab.id}
              onClick={() => setViewMode(tab.id)}
              style={{
                padding: '6px 14px',
                fontSize: 11,
                fontFamily: 'monospace',
                background: viewMode === tab.id ? 'rgba(203,166,247,0.15)' : 'transparent',
                color: viewMode === tab.id ? '#cba6f7' : '#6c7086',
                border: 'none',
                cursor: 'pointer',
                transition: 'all 0.15s',
              }}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Spacer */}
        <div style={{ flex: 1 }} />

        {/* Status rail */}
        {!loading && <StatusRail agents={displayAgents} sseConnected={sseConnected} />}

        {/* Refresh button */}
        <button
          onClick={fetchData}
          style={{
            background: 'rgba(30,30,46,0.8)',
            border: '1px solid rgba(69,71,90,0.4)',
            borderRadius: 6,
            padding: '5px 10px',
            fontSize: 10,
            fontFamily: 'monospace',
            color: '#45475a',
            cursor: 'pointer',
            transition: 'color 0.15s',
          }}
          title={lastRefresh ? `Last updated ${formatLastSeen(lastRefresh / 1000)}` : 'Refresh'}
          onMouseEnter={e => (e.currentTarget.style.color = '#cdd6f4')}
          onMouseLeave={e => (e.currentTarget.style.color = '#45475a')}
        >
          ↺
        </button>
      </div>

      {/* Main content */}
      <div style={{ flex: 1, position: 'relative', overflow: 'hidden' }}>
        {loading ? (
          <div style={{
            height: '100%',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 12,
          }}>
            <div style={{
              width: 32,
              height: 32,
              borderRadius: '50%',
              border: '2px solid rgba(203,166,247,0.2)',
              borderTopColor: '#cba6f7',
              animation: 'spin 0.8s linear infinite',
            }} />
            <span style={{ fontSize: 12, fontFamily: 'monospace', color: '#45475a' }}>
              Scanning agents…
            </span>
            <style>{`@keyframes spin { to { transform: rotate(360deg) } }`}</style>
          </div>
        ) : displayAgents.length === 0 ? (
          <div style={{
            height: '100%',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
          }}>
            <div style={{ fontSize: 40, opacity: 0.3 }}>◎</div>
            <div style={{ fontSize: 13, fontFamily: 'monospace', color: '#45475a' }}>No agents registered</div>
            <div style={{ fontSize: 11, fontFamily: 'monospace', color: '#313244' }}>Agents appear here when they connect to the gateway</div>
          </div>
        ) : viewMode === 'map' ? (
          <OrgMapView agents={displayAgents} onSelectAgent={setSelectedAgent} />
        ) : viewMode === 'grid' ? (
          <GridView agents={displayAgents} onSelectAgent={setSelectedAgent} />
        ) : (
          <FeedView activities={activities} />
        )}

        {/* Detail drawer */}
        {selectedAgent && (
          <AgentDrawer agent={selectedAgent} onClose={() => setSelectedAgent(null)} />
        )}
      </div>
    </div>
  )
}
