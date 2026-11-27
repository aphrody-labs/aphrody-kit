//! Command-first automation registry, sandboxed MCP filesystem confinement (`craft-libs` Rules 14 & 18),
//! and AccessKit-compatible semantic UI tree (`gpui-agent` / `egui_kittest` parity).

use std::collections::BTreeMap;
use std::path::{Component, Path, PathBuf};

use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::geom::CraftRect;

/// Errors raised by command dispatch or automation sandboxing.
#[derive(Debug, Error, Clone, PartialEq, Eq)]
pub enum CommandError {
    #[error("unknown command '{0}'")]
    UnknownCommand(String),
    #[error("command '{id}' failed: {reason}")]
    ExecutionFailed { id: String, reason: String },
    #[error("automation sandbox violation: path '{path}' escapes {scope} root '{root}'")]
    SandboxViolation {
        scope: &'static str,
        path: String,
        root: String,
    },
    #[error("automation sandbox requires non-empty absolute read and write roots")]
    InvalidSandboxRoot,
}

/// Mandatory filesystem confinement for headless CLI & MCP automation entry points.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AutomationSandbox {
    read_root: PathBuf,
    write_root: PathBuf,
}

fn normalize_lexical(path: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for comp in path.components() {
        match comp {
            Component::Prefix(p) => out.push(p.as_os_str()),
            Component::RootDir => out.push(comp.as_os_str()),
            Component::CurDir => {}
            Component::ParentDir => {
                out.pop();
            }
            Component::Normal(seg) => out.push(seg),
        }
    }
    out
}

impl AutomationSandbox {
    /// Construct a sandbox; both roots MUST be absolute (mirroring `craft-libs` Rule 18).
    pub fn new(
        read_root: impl Into<PathBuf>,
        write_root: impl Into<PathBuf>,
    ) -> Result<Self, CommandError> {
        let r = read_root.into();
        let w = write_root.into();
        if !r.is_absolute() || !w.is_absolute() {
            return Err(CommandError::InvalidSandboxRoot);
        }
        Ok(Self {
            read_root: normalize_lexical(&r),
            write_root: normalize_lexical(&w),
        })
    }

    #[must_use]
    pub fn read_root(&self) -> &Path {
        &self.read_root
    }

    #[must_use]
    pub fn write_root(&self) -> &Path {
        &self.write_root
    }

    fn resolve_within(
        root: &Path,
        scope: &'static str,
        candidate: &Path,
    ) -> Result<PathBuf, CommandError> {
        let joined = if candidate.is_absolute() {
            candidate.to_path_buf()
        } else {
            root.join(candidate)
        };
        let normalized = normalize_lexical(&joined);
        if !normalized.starts_with(root) {
            return Err(CommandError::SandboxViolation {
                scope,
                path: candidate.display().to_string(),
                root: root.display().to_string(),
            });
        }
        Ok(normalized)
    }

    /// Resolve a candidate path and guarantee it remains strictly inside `read_root`.
    pub fn resolve_read(&self, candidate: impl AsRef<Path>) -> Result<PathBuf, CommandError> {
        Self::resolve_within(&self.read_root, "read", candidate.as_ref())
    }

    /// Resolve a candidate path and guarantee it remains strictly inside `write_root`.
    pub fn resolve_write(&self, candidate: impl AsRef<Path>) -> Result<PathBuf, CommandError> {
        Self::resolve_within(&self.write_root, "write", candidate.as_ref())
    }
}

/// Static metadata advertised to UI palettes, keymaps, CLI `--help`, and MCP `tools/list`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CommandDescriptor {
    pub id: String,
    pub title: String,
    pub shortcut: Option<String>,
    pub mutates_state: bool,
}

/// Invocation payload passed identically by GUI panels, CLI commands, and MCP calls.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CommandInvocation {
    pub id: String,
    pub args: BTreeMap<String, String>,
}

/// Structured command output returned to both UI notifications and MCP tool callers.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CommandOutput {
    pub id: String,
    pub message: String,
    pub revision_bumped: bool,
}

type BoxedHandler<S> =
    Box<dyn Fn(&mut S, &BTreeMap<String, String>) -> Result<CommandOutput, String>>;

/// Typed registry enforcing that every UI mutation runs through an auditable command.
pub struct CommandRegistry<S> {
    descriptors: BTreeMap<String, CommandDescriptor>,
    handlers: BTreeMap<String, BoxedHandler<S>>,
}

impl<S> std::fmt::Debug for CommandRegistry<S> {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("CommandRegistry")
            .field("commands", &self.descriptors.keys().collect::<Vec<_>>())
            .finish()
    }
}

impl<S> Default for CommandRegistry<S> {
    fn default() -> Self {
        Self::new()
    }
}

impl<S> CommandRegistry<S> {
    #[must_use]
    pub fn new() -> Self {
        Self {
            descriptors: BTreeMap::new(),
            handlers: BTreeMap::new(),
        }
    }

    pub fn register<F>(&mut self, descriptor: CommandDescriptor, handler: F)
    where
        F: Fn(&mut S, &BTreeMap<String, String>) -> Result<CommandOutput, String> + 'static,
    {
        let id = descriptor.id.clone();
        self.descriptors.insert(id.clone(), descriptor);
        self.handlers.insert(id, Box::new(handler));
    }

    #[must_use]
    pub fn list(&self) -> Vec<&CommandDescriptor> {
        self.descriptors.values().collect()
    }

    pub fn dispatch(
        &self,
        state: &mut S,
        invocation: &CommandInvocation,
    ) -> Result<CommandOutput, CommandError> {
        let handler = self
            .handlers
            .get(&invocation.id)
            .ok_or_else(|| CommandError::UnknownCommand(invocation.id.clone()))?;
        handler(state, &invocation.args).map_err(|reason| CommandError::ExecutionFailed {
            id: invocation.id.clone(),
            reason,
        })
    }
}

/// AccessKit-aligned semantic role for headless testing and AI agent inspection.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum SemanticRole {
    Window,
    Panel,
    Toolbar,
    Canvas,
    Button,
    TextInput,
    Checkbox,
    List,
    ListItem,
    Dialog,
    Label,
}

/// Semantic UI node mirroring AccessKit / `gpui-agent` snapshots.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SemanticNode {
    pub id: u64,
    pub role: SemanticRole,
    pub label: String,
    pub bounds: CraftRect,
    pub command_id: Option<String>,
    pub focused: bool,
    pub disabled: bool,
    pub children: Vec<u64>,
}

/// Flat-indexed semantic tree supporting `egui_kittest`-style semantic queries and hit-testing.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct SemanticTree {
    pub root: Option<u64>,
    pub nodes: BTreeMap<u64, SemanticNode>,
}

impl SemanticTree {
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    pub fn insert(&mut self, node: SemanticNode) {
        if self.root.is_none() {
            self.root = Some(node.id);
        }
        self.nodes.insert(node.id, node);
    }

    #[must_use]
    pub fn find_by_label(&self, label: &str) -> Option<&SemanticNode> {
        self.nodes.values().find(|n| n.label == label)
    }

    #[must_use]
    pub fn find_by_role(&self, role: SemanticRole) -> Vec<&SemanticNode> {
        self.nodes.values().filter(|n| n.role == role).collect()
    }

    /// Return the deepest enabled node whose bounds contain `(x, y)`.
    #[must_use]
    pub fn hit_test(&self, x: f32, y: f32) -> Option<&SemanticNode> {
        let root_id = self.root?;
        self.hit_test_node(root_id, x, y)
    }

    fn hit_test_node(&self, id: u64, x: f32, y: f32) -> Option<&SemanticNode> {
        let node = self.nodes.get(&id)?;
        if node.disabled || !node.bounds.contains(x, y) {
            return None;
        }
        for &child_id in node.children.iter().rev() {
            if let Some(hit) = self.hit_test_node(child_id, x, y) {
                return Some(hit);
            }
        }
        Some(node)
    }
}
