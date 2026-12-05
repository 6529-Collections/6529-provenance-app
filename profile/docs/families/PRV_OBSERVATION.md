# PRV_OBSERVATION

A `PRV_OBSERVATION` record gives a measurement by a stated method over a stated interval. The
schema is `PRV_OBSERVATION_V1.2`.
Records under `PRV_OBSERVATION_V1.1` and `PRV_OBSERVATION_V1.0` follow the earlier schemas ([V1.2](../README.md#v12), [V1.1](../README.md#v11)).

The kinds are `condition`, `fixity`, `render_capture`, `chain_state`, `api_status`,
`publication_capture`, `market_data` and `technical_analysis`.

Each observation is one subject. A second condition report is a new subject, and a new version of
the first corrects only the first.

`effective_at` is the end of the observation. It equals `body.observed_to`, and the checker
rejects a payload where it does not, with one exception from V1.3. The registry stores
`effective_at` as a Unix time from 1970-01-01T00:00:01Z, so an observation that ended earlier,
such as a condition report from a 1955 paper file, cannot carry its end there. Under V1.3, when
`observed_to` falls before 1970-01-01T00:00:01Z, `effective_at` is when the institution's statement
takes effect, later than `observed_to`, as for an event. `observed_from` and `observed_to` take any
year. [`observation.example-condition-1955.v1-3.json`](../../examples/valid/observation.example-condition-1955.v1-3.json)
is such a report, and V1.2 refuses the same record
([`observation-before-1970-v1-2.json`](../../examples/invalid/observation-before-1970-v1-2.json)).

`assertion.mode` is `observed`.

## Body

| Field | Required | Meaning |
| --- | --- | --- |
| `method` | yes | `{name, version, ref}`: what was done, so another observer can repeat it |
| `observed_from`, `observed_to` | yes | The interval, UTC |
| `target` | yes | What was measured |
| `result` | yes | The measured values, as an object. Numbers are integers; a value with a fraction is a string with its unit. |
| `observer` | no | Who observed, with a role |
| `environment` | no | Software, hardware or network the result depends on |

Public observations carry `evidence`. An observation states what held at a time by a method, and
says nothing about later.

## Examples

- [`observation.example-fixity.json`](../../examples/valid/observation.example-fixity.json), an
  invented fixity check of a file index.
- [`observation.example-sealed.json`](../../examples/valid/observation.example-sealed.json), an
  invented condition report whose body is sealed ([gaps.md](../gaps.md#sealed-records)).
