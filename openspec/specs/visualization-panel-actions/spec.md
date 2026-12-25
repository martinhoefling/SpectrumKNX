# visualization-panel-actions Specification

## Purpose

Defines behavior requirements for closing the Visualization panel and clearing selected targets inside the Visualization sidebar.

## Requirements

### Requirement: Close Visualization Panel via Header Icon

The system SHALL allow users to close the fixed Visualization panel using an X
close button in the panel's header, returning to the fixed Telegram List.
Additional Visualization instances SHALL NOT use that X as a catalog-preserving
hide; they SHALL be removed via the additional-view trash control when deletion
is allowed.

#### Scenario: Close visualization panel

- **WHEN** the user clicks the X close button in the top-right header of the
  fixed Visualization panel
- **THEN** the system SHALL close the fixed Visualization panel and navigate
  back to the fixed Telegram List

#### Scenario: Additional visualization uses trash

- **WHEN** an additional Visualization instance is active
- **THEN** deleting it uses the additional-view trash control rather than the
  fixed Visualization header X alone

### Requirement: Clear Selected Targets in Sidebar

The system SHALL allow users to clear all selected plot targets from the
sidebar of the active Visualization instance (fixed or additional) using a clear
button. Clearing SHALL affect only that instance's plot selection.

#### Scenario: Clear all selected targets

- **WHEN** the user clicks the clear button in the header of the Targets sidebar
  on the active Visualization instance
- **THEN** the system SHALL uncheck all currently selected targets for that
  instance, updating that instance's visualization

#### Scenario: Clear does not wipe another visualization instance

- **WHEN** the fixed Visualization has plot members and an additional
  Visualization instance's sidebar clear is invoked
- **THEN** only the additional instance's plot selection is cleared
