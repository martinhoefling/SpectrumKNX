## Purpose

This capability defines the synchronization between the IndexedDB persistent telegram cache and the coverage tracking system, as well as the behavior of the background history loader under buffer capacity pressure.

## Requirements

### Requirement: Synchronized Cache Coverage Ingestion
The system SHALL ensure that a time interval is marked as covered in the coverage tracker and persisted to local storage only after the telegrams within that interval have been successfully written to the IndexedDB persistent cache.

#### Scenario: Successful database write
- **WHEN** live or fetched telegrams are successfully written to the IndexedDB persistent cache
- **THEN** the corresponding time range is marked as covered in the coverage tracker and saved to local storage

#### Scenario: Failed database write
- **WHEN** a batch of telegrams fails to write to the IndexedDB persistent cache
- **THEN** the corresponding time range MUST NOT be marked as covered in the coverage tracker

### Requirement: Continuous History Paging and Eviction
The system SHALL continue paging backward and loading historical telegrams for a requested range even when the in-memory buffer is at maximum capacity, persisting those chunks to the IndexedDB cache and marking coverage. Chunks that would only be evicted from the in-memory buffer MUST NOT be merged into it, and the visible history-loading indicator MUST clear once paging has switched to that silent cache fill.

#### Scenario: Load range on full buffer
- **WHEN** a user loads history for a specific range and the in-memory buffer is full
- **THEN** the history loader continues fetching chunks for that range into the IndexedDB cache (and coverage) rather than breaking out early, without merging discardable chunks into the in-memory buffer

#### Scenario: Spinner clears on silent cache fill
- **WHEN** a user-initiated history load switches to IndexedDB-only paging because the in-memory buffer cannot retain further chunks
- **THEN** the visible history-loading indicator clears while the silent cache fill may still be in flight
