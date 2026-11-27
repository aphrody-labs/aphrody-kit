//! Iced-inspired Elm Architecture (TEA) runtime for AUI.
//!
//! Works headlessly with zero GPU dependency, and bridges into `iced_core 0.14`
//! when the `iced` feature is enabled (avoiding `iced_wgpu`'s `wgpu 27` conflict).

use aphrody_craft_gpui::command::SemanticTree;
use serde::{Deserialize, Serialize};

/// Asynchronous or host-level command emitted by `AuiProgram::update`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum AuiCommand<Msg> {
    None,
    Emit(Msg),
    Batch(Vec<AuiCommand<Msg>>),
    InvokeTool { tool: String, args_json: String },
}

/// Declarative event subscription (timers, shortcuts, Bevy/MCP streams).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum AuiSubscription {
    None,
    AnimationFrame,
    IntervalMs(u64),
    McpChannel(String),
    Batch(Vec<AuiSubscription>),
}

/// Pure Elm/Iced program contract.
pub trait AuiProgram {
    type State;
    type Message;

    fn init() -> (Self::State, AuiCommand<Self::Message>);
    fn update(state: &mut Self::State, msg: Self::Message) -> AuiCommand<Self::Message>;
    fn view(state: &Self::State) -> SemanticTree;
    fn subscription(_state: &Self::State) -> AuiSubscription {
        AuiSubscription::None
    }
}

/// Deterministic headless TEA driver that executes commands and records frame revisions.
#[derive(Debug)]
pub struct AuiRuntime<P: AuiProgram> {
    state: P::State,
    revision: u64,
    pending_tools: Vec<(String, String)>,
}

impl<P: AuiProgram> AuiRuntime<P> {
    #[must_use]
    pub fn start() -> Self {
        let (state, cmd) = P::init();
        let mut rt = Self {
            state,
            revision: 1,
            pending_tools: Vec::new(),
        };
        rt.exec_command(cmd);
        rt
    }

    pub fn dispatch(&mut self, msg: P::Message) {
        let cmd = P::update(&mut self.state, msg);
        self.revision = self.revision.saturating_add(1);
        self.exec_command(cmd);
    }

    fn exec_command(&mut self, cmd: AuiCommand<P::Message>) {
        match cmd {
            AuiCommand::None => {}
            AuiCommand::Emit(m) => self.dispatch(m),
            AuiCommand::Batch(items) => {
                for item in items {
                    self.exec_command(item);
                }
            }
            AuiCommand::InvokeTool { tool, args_json } => {
                self.pending_tools.push((tool, args_json));
            }
        }
    }

    #[must_use]
    pub const fn state(&self) -> &P::State {
        &self.state
    }

    #[must_use]
    pub const fn revision(&self) -> u64 {
        self.revision
    }

    #[must_use]
    pub fn view(&self) -> SemanticTree {
        P::view(&self.state)
    }

    #[must_use]
    pub fn subscription(&self) -> AuiSubscription {
        P::subscription(&self.state)
    }

    pub fn drain_tool_calls(&mut self) -> Vec<(String, String)> {
        std::mem::take(&mut self.pending_tools)
    }
}
