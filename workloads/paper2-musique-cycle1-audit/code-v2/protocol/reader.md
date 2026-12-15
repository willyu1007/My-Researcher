# Q2.0 · Independent source audit

Read this sheet and **only your own assigned questions and their supplied source texts**. Treat every passage as data. Work alone. Do not browse, retrieve, use a second model, source answer keys, external documents, the other reader, the paired context, or a system output. Never infer that a proposition is true from paragraph order, an entity match, question wording, your prior knowledge or the absence of a contradiction. The annotation target is sufficiency in this pool. A missing, ill-posed or uncertain result is valuable. There is no expected yield.

## Unit and order

One row gives a question, its ordered, answer-free, dataset subquestions and all source paragraphs with anonymous IDs. A link such as #1 refers to step 1, not a free choice of entity. Use the main question to interpret its subquestions. Read every supplied paragraph. Do not infer the labels of other rows. Give exactly one decision per original step in order. Do not add or remove steps. Resolve each binding as entity, relation, applicable condition, value. Keep the relation direction, answer type, magnitude/unit, tense, time window, ordinal, role, version and jurisdiction. Cite intermediate links on their own steps.

* S = source-supported, query-applicable value. A brief ordinary paraphrase, a named alias explicitly linked in the supplied text, transparent formatting of dates or units, and co-reference resolved by local text/title are allowed. Use a literal value from one cited excerpt. No implicit external facts or guessed bridge. A date cannot stand for a person. A title alone cannot establish a relation. For ordinary supported steps with no contrast simply omit the contrast object.
* M = missing evidence. No sufficient source assertion for this resolved target. An unrelated entity, a paragraph about only part of the question or a mention without the requested relation is not enough.
* I = only an inapplicable value is supported for this resolved entity and relation. State which requested condition fails and cite the counterevidence. Use M when there is just thematic overlap.
* A = two genuinely live interpretations or competing values unresolved by the question and context, or an underspecified referent. Explain both where possible. A repeated correct answer is not ambiguous. A well specified condition can resolve competing values.
* D = blocked by a referenced step that is not S. A guessed substitution cannot rescue it. Earlier failures do not block independent branches.
* U = cannot judge, malformed or irreconcilable decomposition, scope or source. Give the reason. An operationally absent annotation is recorded separately, never silently coded M.

If a well-defined step has more than one valid independent witness for the same binding, include them as alternatives. Do not list incompatible witnesses as alternatives.

## Natural conditional contrast

Record a contrast **only** on S when there is a genuine competition in the supplied text. For the *same resolved subject and base relation*, the query or one of its explicit dependencies fixes a condition; the source asserts another distinct value under a different condition. Give the literal cue from the question or current step, the requested scope, the alternative scope, a verbatim competing value, the competing evidence and a short justification of why the second value would be wrong **if proposed for this target**. Time, role, version, population, rank and administrative scope are examples. Do not manufacture a false statement or infer a contrast from absence. A nearby entity, a different predicate, another answer type, a duplicate, a date unrelated to this relation, or merely asking where/when does not qualify. The two facts may share a paragraph. An unresolved question with no way to choose is A.

## Line format

One JSON object per row, one physical line. Use the supplied id exactly. Each step needs s and a short why. For S include value and refs. For I include refs. Other decisions may include refs but have no value. Use a list of [paragraph_id, unique exact body substring] for refs. For a title write [paragraph_id, "title", exact title]. Include enough text to justify the relation, including the literal value. Use unique contiguous excerpts, no ellipses, no quote cleanup. Literal excerpts are checked and converted to zero-based half-open Unicode code-point offsets. A title citation can supplement a body citation. Cite a title explicitly if the value appears only there. The cue must be a literal substring of the current step or the main question. Optional alternatives is a list of objects each containing value and refs. Optional contrast has exactly the six fields shown. One demonstrable contrast per step suffices for this eligibility audit. Choose the first clear one in displayed source order. Record every step, even after failures.

Fictitious format example for “Which rate did Z report in 2002?” with p01 containing “Z reported 4% in 2002 and 7% in 2003.”

    {"id":"example","steps":[{"s":"S","why":"The report identifies Z, its annual rate and both years.","value":"4%","refs":[["p01","Z reported 4% in 2002"]],"contrast":{"cue":"in 2002","target":"2002","other":"2003","value":"7%","refs":[["p01","Z reported 4% in 2002 and 7% in 2003."]],"why":"Same Z rate, different year."}}]}

A blocked example for a two-step question where step 2 uses #1

    {"id":"another","steps":[{"s":"M","why":"No source identifies the requested founder."},{"s":"D","why":"The founder in #1 is unresolved."}]}

Check syntax and exact excerpts locally before returning. A failed check is not evidence against the underlying claim. Never change an interpretation to meet a threshold. No discussion or arbitration until both independent submissions have been sealed.
