# Checkout

## R01 Pool slots occupied
All pool slots occupied with repeated acquisition failures indicate pool exhaustion. Check active connections before escalation.

## R02 Discount parser
Discount parser rejections after a ruleset change suggest incompatible coupon syntax. Check coupon rules against the accepted format.

## R03 Tax latency
Slow tax lookup after a regional shift points to tax latency. Review tax lookup timing by region.

## R04 Card verification
When card payments are denied after verification changes, suspect a policy version mismatch. Compare policy versions across verification stages.

## R05 Receipt fallback
Plain receipt fallback with missing typefaces suggests a font loading failure. Inspect the font manifest for the new layout.

# Search

## R06 Refresh queue
Rising index queue depth and slow refresh workers suggest index lag from constrained storage. Review disk reads during refresh.

## R07 Suggestions
Suggestion cache misses after clearing entries indicate a cold cache. Check cache hit rates as suggestions refill.

## R08 Search partitions
Unavailable partitions after a shard move point to shard allocation failure. Review partition placement and remaining capacity.

## R09 Gateway handshakes
Rejected handshakes after trust changes suggest an untrusted certificate chain. Inspect the trust bundle for missing issuers.

## R10 Ranking stage
Ranking stage waits after enabling additional scoring suggest feature lookup latency. Review feature timing across ranking stages.

# Media

## R11 Preview workers
A growing preview backlog with no idle slots suggests worker saturation. Check worker capacity against incoming preview jobs.

## R12 Replica manifests
Missing assets at a new location while originals remain readable suggest a replication gap. Compare replica manifests with original inventory.

## R13 Object sweep
Unused objects remaining after sweep checks suggest a retention lock. Review retention dates for the remaining objects.

## R14 Upload signatures
Upload rejection after a key rotation suggests a signature mismatch. Compare signing key versions across upload stages.

## R15 Edge cache misses
Repeated origin reads for the same thumbnail suggest premature cache expiry. Check object lifetime against the prior cache policy.

# Dispatch

## R16 Message routes
Unrouted messages with no matching routes after a table replacement indicate missing routes. Review the routing table for destination coverage.

## R17 Delivery retries
Delivery retries and downstream rate limit responses indicate throttling. Check rate limits against recent delivery volume.

## R18 Audit scheduler
A duplicate audit suppressed with one delivery record indicates repeated scheduling. Review scheduler history for duplicate triggers.

## R19 Relay subscription
Unassigned topics after a regional relay change suggest subscription loss. Check topic ownership for the affected relay group.

## R20 Delivery confirmation
When delivery monitors disagree, a receipt sample is necessary before assigning impact. Leave the cause unresolved without independent receipts.

# Ledger

## R21 Settlement rows
Long lock waits during settlement suggest lock contention. Review lock holders on settlement rows.

## R22 Posting schema
Rejected writes with a required column absent suggest a schema mismatch. Compare required columns with the active schema.

## R23 Currency rates
Stale exchange rates following a refresh suggest an incomplete rate update. Review rate timestamps for affected currencies.

## R24 Checksum audit
A checksum audit succeeding on retry after a snapshot expired suggests snapshot expiry. Review snapshot lifetime and audit duration.

## R25 Reconciliation spill
Repeated spill to temporary storage during reconciliation suggests memory pressure. Review batch memory relative to input size.

# Identity

## R26 Directory replication
New permissions missing in one region during resynchronization suggest replica lag. Compare replication offsets across regions.

## R27 Session store
When the session store refuses all new connections, suspect a connection limit. Review connection counts against the configured ceiling.

## R28 Rule cache
Rule cache warmup taking longer than expected with successful policy checks suggests a cold cache. Review warmup duration for recent rule changes.

## R29 Consent flow
Repeated consent requests after a flow change suggest a redirect loop. Inspect redirect targets for circular references.

## R30 Directory lookup
Directory lookup scanning all records during rebuild suggests an unavailable index. Review index rebuild progress and scan duration.

# Archive

## R31 Backup writes
All backup writes failing with no space remaining indicate storage exhaustion. Check free space on the archive volume.

## R32 Retained snapshots
Expired snapshots retained under an extended policy indicate a retention extension. Review retention policy dates against scheduled expiry.

## R33 Restore workers
A growing restore queue after fleet resizing suggests worker saturation. Review worker availability against pending restore jobs.

## R34 Verification totals
Conflicting verification totals require an independent sample of readable sets. Leave integrity unresolved when no such sample is provided.

## R35 Cold tier
Unsuccessful cold tier reads after rotation suggest a key version mismatch. Compare key versions for recent and historical sets.
