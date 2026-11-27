//! Pop!_OS `libcosmic` adaptive shell & surface hierarchy contract for AUI.

use serde::{Deserialize, Serialize};

/// Responsive breakpoints matching `libcosmic` / Material 3 / desktop shell classes.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum AdaptiveBreakpoint {
    /// `< 600px` — single-column mobile / compact drawer.
    Compact,
    /// `600..900px` — tablet / condensed rail.
    Medium,
    /// `900..1280px` — laptop / expanded rail + context drawer.
    Expanded,
    /// `>= 1280px` — desktop / full split workspace + inspector.
    Desktop,
}

impl AdaptiveBreakpoint {
    #[must_use]
    pub const fn from_width_px(width_px: u32) -> Self {
        if width_px < 600 {
            Self::Compact
        } else if width_px < 900 {
            Self::Medium
        } else if width_px < 1280 {
            Self::Expanded
        } else {
            Self::Desktop
        }
    }
}

/// COSMIC navigation chrome layout derived from the active breakpoint.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum NavigationLayout {
    BottomBar,
    CondensedRail,
    ExpandedSidebar,
    SplitWorkspace,
}

/// COSMIC spacing density tier.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum CosmicDensity {
    Compact,
    Standard,
    Spacious,
}

/// COSMIC surface layering role (Background -> Primary -> Secondary).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum CosmicSurfaceRole {
    Background,
    PrimaryContainer,
    SecondaryContainer,
    HeaderBar,
    ContextDrawer,
}

/// Complete COSMIC desktop shell chrome state for a viewport.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct CosmicChrome {
    pub breakpoint: AdaptiveBreakpoint,
    pub nav_layout: NavigationLayout,
    pub density: CosmicDensity,
    pub show_header_bar: bool,
    pub show_context_drawer: bool,
    pub header_height_px: u16,
    pub nav_width_px: u16,
    pub drawer_width_px: u16,
}

impl CosmicChrome {
    #[must_use]
    pub const fn for_viewport(width_px: u32, density: CosmicDensity, drawer_open: bool) -> Self {
        let breakpoint = AdaptiveBreakpoint::from_width_px(width_px);
        let nav_layout = match breakpoint {
            AdaptiveBreakpoint::Compact => NavigationLayout::BottomBar,
            AdaptiveBreakpoint::Medium => NavigationLayout::CondensedRail,
            AdaptiveBreakpoint::Expanded => NavigationLayout::ExpandedSidebar,
            AdaptiveBreakpoint::Desktop => NavigationLayout::SplitWorkspace,
        };
        let header_height_px = match density {
            CosmicDensity::Compact => 40,
            CosmicDensity::Standard => 48,
            CosmicDensity::Spacious => 56,
        };
        let nav_width_px = match nav_layout {
            NavigationLayout::BottomBar => 0,
            NavigationLayout::CondensedRail => 72,
            NavigationLayout::ExpandedSidebar => 240,
            NavigationLayout::SplitWorkspace => 264,
        };
        let show_context_drawer = drawer_open && !matches!(breakpoint, AdaptiveBreakpoint::Compact);
        let drawer_width_px = if show_context_drawer { 320 } else { 0 };
        Self {
            breakpoint,
            nav_layout,
            density,
            show_header_bar: true,
            show_context_drawer,
            header_height_px,
            nav_width_px,
            drawer_width_px,
        }
    }
}
