---
_$_import: a-quiz
---

We need good databases **because integrity matters**. The word "database" simply refers to a collection of data. That collection can have few or many rules about what the data can be and who can change it. Spreadsheets have few rules--they simply *hold* data. Good databases have **constraints&#x20;**&#x77;hich are carefully designed to *defend* that data. A flat file will accept anything you type even if it will cause problems; a good database rejects bad data the moment it arrives. This chapter is about three ways well-designed databases preserve **data integrity**— and why that is so important when we are creating a digital product.

::: {.learning}
Learning Objectives

::: {.objectives}
1. Explain why a database protects data better than a spreadsheet or flat file
2. Use a **primary key** to give every row a unique identity
3. Add **constraints** — data types, `NOT NULL`, `UNIQUE` — that reject bad data on arrival
4. Use a **foreign key** to enforce a valid relationship between tables
:::
:::

<style>
.with-portrait { display: flex; align-items: center; gap: 1.25rem; }
.with-portrait img { flex: none; width: 8.5rem; height: auto; margin: 0; border-radius: 6px; }
.with-portrait > div { min-width: 0; }
@media (max-width: 600px) { .with-portrait { flex-direction: column; align-items: flex-start; } }
</style>

<blockquote class="with-portrait">
<img src="images/karl-maeser.jpg" alt="Portrait of Karl G. Maeser" width="539" height="495">
<div><p>"Stand me on the floor and draw a chalk line around me and have me give my word of honor never to cross it. Can I get out of that circle? No, never! I'd die first."</p><p>— Karl G. Maeser, on integrity</p></div>
</blockquote>

In a person, integrity means keeping your word even when nobody is checking. In data, it means the records stay accurate, complete, and consistent, no matter who enters them or how rushed they are.

People tend to track information in whatever is handy, and that is usually a spreadsheet. It works well while the list is short and one person looks after it. Then the list grows, more people edit it, and each of them has a different way of writing a name, a date, or they delete something unexpectedly. The spreadsheet accepts all of it. The trouble shows up later, when someone asks a simple question and the data can't answer it.

A database can be built with chalk lines, and that integrity has enormous value, especially as data grows larger and more complex. You set the rules, and the database management software holds every new or changed data to those rules. Before you build one, spend a few minutes with a spreadsheet that has no rules:

<link rel="stylesheet" href="images/is302.css">

<div class="touchpoint" data-label="Messy spreadsheets"></div>

## Warm-up: the art-insurance sheet

You step into a new position with Allianz insurance that includes managing some artwork insurance policies. Your predecessor hands off the data to you, along with some questions from your new manager.

::: {.tip}
> **Warm-up**
>
> With a neighbor, answer one or two of the questions below the spreadsheet. Try it on your own first, then use AI if you want, and write your answers down.
>
> **Goal:** recognize how data without rules leads to data without integrity.
:::

<link rel="stylesheet" href="images/sheet.css">
<div id="art-sheet"><p>The spreadsheet did not load. <a href="https://t.ly/9CKx-">Open it in Google Sheets</a> instead.</p></div>

Prefer Google Sheets? [Open the same data there](https://t.ly/9CKx-).

<div class="sheet-qs" data-pagefind-ignore>
<p class="sheet-qs-title">Questions from your new manager</p>
<ol>
<li><label for="art-q1">How many pieces are currently or were previously privately owned?</label>
<textarea id="art-q1" rows="1" placeholder="Your answer"></textarea>
<button type="button" class="sheet-btn go" disabled>Submit</button>
<div class="sheet-answer" tabindex="-1" hidden><p><strong>Answer: At least 9, plus the unknowns.</strong></p><p>The sheet has no single way to say "private." Look through the Owner column and you find "Private owner," "Privately owned," "individual owner," "anonymous p. o.," and five versions of "Musk." A filter on the word "private" finds only two of the nine. "Jack Henry" looks like a tenth, but it is a company. Another 48 pieces have an owner that is blank or "Unknown," and any of those could be private too.</p></div></li>
<li><label for="art-q2">How many of those are from the 1500s?</label>
<textarea id="art-q2" rows="1" placeholder="Your answer"></textarea>
<button type="button" class="sheet-btn go" disabled>Submit</button>
<div class="sheet-answer" tabindex="-1" hidden><p><strong>Answer: 3 or 4.</strong></p><p>Three are clear: 1526, 1590, and "1550-1585." The fourth is dated "btwn 1588-1610," so it might be from the 1500s and might not. Because the column accepts any text, some dates are years, some are ranges, and some are guesses, and you can't reliably sort or count them.</p></div></li>
<li><label for="art-q3">How long have our highest-value pieces of art been insured?</label>
<textarea id="art-q3" rows="1" placeholder="Your answer"></textarea>
<button type="button" class="sheet-btn go" disabled>Submit</button>
<div class="sheet-answer" tabindex="-1" hidden><p><strong>Answer: No idea.</strong></p><p>The sheet never recorded when any policy started, so no amount of sorting or filtering will answer this. Someone should have thought to track it. Careful database design starts with the questions people will ask, so the data they need gets captured.</p></div></li>
</ol>
</div>

### What ad-hoc tracking costs you

When a spreadsheet is the only rulebook, the answers get messy fast — nine-plus different "owners" (`"private"`, `"p. o."`, `"musk"`), a company mixed in with people, blanks that might mean "unknown" or might mean nothing, and edits nobody can trace.

- Inefficient, and drifts into inconsistencies
- Invites data errors (wrong types, impossible values)
- Invites user errors (duplicates, typos, blanks)
- Needed information turns out to be missing entirely

<div class="touchpoint" data-label="Tables without rules"></div>

## Good databases RULE

Spreadsheets hold data. Databases defend it — in three ways:

- **Identity.** Every row gets a unique key, so the database can tell any two records apart — even when every other value is identical.
- **Constraints.** Rules live in the data layer — required fields, unique values, valid ranges. Enforced every time.
- **Relationships.** Tables reference each other, and the database guarantees those references stay valid.

Every box below this point is a live PostgreSQL database running inside this tab. Read the section, then run the exercise in it — you build a little, try to break it, and watch which attempts the database refuses. Press **Schema** in any exercise to see the tables as they stand.

<div class="is302 lesson">
<div class="card lab-note">
<h3>The editor needs a keyboard</h3>
<p>On a phone you get the SQL for every exercise, syntax-highlighted and
copyable, but not a box to run it in. Open this chapter on a laptop for the
live database — everything else reads fine here.</p>
</div>
<div class="tryit" data-expect="ok">
<h3>Build the spreadsheet, in SQL</h3>
<p>No keys, no required fields, prices as text — the sheet you just looked at,
as a table.</p>
<div class="codewrap"><div class="codetools"><button class="copy-btn" type="button" aria-label="Copy code">Copy</button></div>
<pre class="codeblock"><span class="k">DROP TABLE IF EXISTS</span> art;
<span class="k">CREATE TABLE</span> art (
  art_name        <span class="t">VARCHAR(255)</span>,
  owner           <span class="t">VARCHAR(255)</span>,
  artist          <span class="t">VARCHAR(255)</span>,
  insurance_value <span class="t">VARCHAR(255)</span>
);
&#32;
<span class="k">INSERT INTO</span> art (art_name, artist, insurance_value)
<span class="k">VALUES</span>
  ('Mona Lisa', 'da Vinci', '900000'),
  (<span class="k">NULL</span>, 'van Gogh', '60000'),   <span class="c">-- a nameless piece</span>
  ('The Scream', 'Munch', '12000'),
  ('The Scream', 'Munch', '12000');  <span class="c">-- an exact duplicate</span></pre></div>
<div class="callout warn"><span class="ico"></span><div class="body"><b>Everything is accepted</b>
<p>A row with no name, a price stored as text, and two Screams you can't tell apart — all stored without a complaint.</p></div></div>
</div>
<div class="tryit" data-expect="ok">
<h3>Look at the damage</h3>
<div class="codewrap"><div class="codetools"><button class="copy-btn" type="button" aria-label="Copy code">Copy</button></div>
<pre class="codeblock"><span class="k">SELECT</span> * <span class="k">FROM</span> art;   <span class="c">-- which Scream is which? who is the nameless piece?</span></pre></div>
</div>
</div>

<div class="touchpoint" data-label="Primary keys"></div>

## Identity: primary keys

A **primary key** is one column (or a set of columns) that uniquely identifies every row — the database's guarantee that no two records can ever be confused.

<div class="is302 lesson">
<div class="compare">
<div class="card no">
<h3>Without a PK</h3>
<table class="dtable">
<thead><tr><th>name</th><th>major</th></tr></thead>
<tbody>
<tr><td>Maya</td><td>IS</td></tr>
<tr class="bad"><td>Maya</td><td>IS</td></tr>
</tbody>
</table>
<div class="cap no">duplicate accepted — no error</div>
</div>
<div class="card yes">
<h3>With a PK</h3>
<table class="dtable">
<thead><tr><th>id (PK)</th><th>name</th><th>major</th></tr></thead>
<tbody>
<tr><td>1</td><td>Maya</td><td>IS</td></tr>
<tr><td>2</td><td>Maya</td><td>IS</td></tr>
</tbody>
</table>
<div class="cap yes">two Mayas, zero ambiguity</div>
</div>
</div>
</div>

<div class="is302 lesson">
<div class="tryit" data-expect="ok">
<h3>Start over with identity and a required name</h3>
<div class="codewrap"><div class="codetools"><button class="copy-btn" type="button" aria-label="Copy code">Copy</button></div>
<pre class="codeblock"><span class="k">DROP TABLE</span> art;
<span class="k">CREATE TABLE</span> art (
  art_id          <span class="t">SERIAL</span> <span class="k">PRIMARY KEY</span>,
  art_name        <span class="t">VARCHAR(255)</span> <span class="k">NOT NULL</span>,
  artist          <span class="t">VARCHAR(255)</span>,
  insurance_value <span class="t">VARCHAR(255)</span>
);
&#32;
<span class="k">INSERT INTO</span> art (art_id, art_name, artist, insurance_value)
<span class="k">VALUES</span>
  (1, 'The Scream', 'Munch', '12000'),
  (2, 'Mona Lisa', 'da Vinci', '900000');</pre></div>
<div class="callout ok"><span class="ico"></span><div class="body"><b>Identity, guaranteed</b>
<p>The schema now marks <code>art_id</code> as <code>PK</code> and <code>art_name</code> as <code>NOT NULL</code>. Nothing has been refused yet — that is the next exercise.</p></div></div>
</div>
<div class="tryit" data-expect="duplicate key value violates unique constraint">
<h3>Try to reuse an identity</h3>
<div class="codewrap"><div class="codetools"><button class="copy-btn" type="button" aria-label="Copy code">Copy</button></div>
<pre class="codeblock"><span class="c">-- art_id 1 already belongs to The Scream:</span>
<span class="k">INSERT INTO</span> art (art_id, art_name) <span class="k">VALUES</span> (1, 'The Scream');</pre></div>
<div class="callout ok"><span class="ico"></span><div class="body"><b>The duplicate is refused</b>
<p>The primary key makes a second row with <code>art_id</code> 1 impossible. Two paintings can share a name; they cannot share an identity.</p></div></div>
</div>
</div>

<div class="touchpoint" data-label="Constraints"></div>

## Constraints

A **constraint** is a rule enforced every time a change to the data is attempted — `NOT NULL`, `UNIQUE`, `CHECK`, and the column's data type. Invalid values are refused immediately, not discovered later.

<div class="is302 lesson">
<div class="compare">
<div class="card no">
<h3>Without constraints</h3>
<table class="dtable">
<thead><tr><th>email</th><th>age</th></tr></thead>
<tbody>
<tr><td>maya@byu.edu</td><td>25</td></tr>
<tr class="bad"><td>maya@byu.edu</td><td>NULL</td></tr>
</tbody>
</table>
<div class="cap no">duplicate email, unknown age — both stored</div>
</div>
<div class="card yes">
<h3>With constraints</h3>
<table class="dtable">
<thead><tr><th>email UNIQUE</th><th>age NOT NULL</th><th>status</th></tr></thead>
<tbody>
<tr><td>maya@byu.edu</td><td>25</td><td>accepted</td></tr>
<tr class="bad"><td>maya@byu.edu</td><td>NULL</td><td>rejected</td></tr>
</tbody>
</table>
<div class="cap yes">the invalid row is refused</div>
</div>
</div>
</div>

<div class="is302 lesson">
<div class="tryit" data-expect="violates not-null constraint">
<h3>Try to store a nameless piece</h3>
<div class="codewrap"><div class="codetools"><button class="copy-btn" type="button" aria-label="Copy code">Copy</button></div>
<pre class="codeblock"><span class="c">-- the first exercise accepted this row without complaint:</span>
<span class="k">INSERT INTO</span> art (art_name) <span class="k">VALUES</span> (<span class="k">NULL</span>);</pre></div>
<div class="callout ok"><span class="ico"></span><div class="body"><b>The nameless row is refused</b>
<p><code>NOT NULL</code> is the whole difference. The same insert that sailed into the loose table is stopped at the door.</p></div></div>
</div>
<div class="tryit" data-expect="ok">
<h3>Make the value a real number</h3>
<p>Re-create the table with <code>insurance_value INTEGER</code> instead of text.</p>
<div class="codewrap"><div class="codetools"><button class="copy-btn" type="button" aria-label="Copy code">Copy</button></div>
<pre class="codeblock"><span class="k">DROP TABLE</span> art;
<span class="k">CREATE TABLE</span> art (
  art_id          <span class="t">SERIAL</span> <span class="k">PRIMARY KEY</span>,
  art_name        <span class="t">VARCHAR(255)</span> <span class="k">NOT NULL</span>,
  artist          <span class="t">VARCHAR(255)</span>,
  insurance_value <span class="t">INTEGER</span>
);
&#32;
<span class="k">INSERT INTO</span> art (art_id, art_name, artist, insurance_value)
<span class="k">VALUES</span> (1, 'The Scream', 'Munch', 12000);</pre></div>
<div class="callout ok"><span class="ico"></span><div class="body"><b>The type is the rule</b>
<p>The schema now reads <code>integer</code>, not <code>varchar</code>. That column has stopped being a place to put characters.</p></div></div>
</div>
<div class="tryit" data-expect="invalid input syntax for type integer">
<h3>Try to store text in it</h3>
<div class="codewrap"><div class="codetools"><button class="copy-btn" type="button" aria-label="Copy code">Copy</button></div>
<pre class="codeblock"><span class="k">INSERT INTO</span> art (art_id, art_name, insurance_value)
<span class="k">VALUES</span> (2, 'Guernica', 'a fortune');   <span class="c">-- forbidden!</span></pre></div>
<div class="callout ok"><span class="ico"></span><div class="body"><b>Type rejected</b>
<p>The data type is itself a constraint: <code>'a fortune'</code> is not an integer, so it never gets in.</p></div></div>
</div>
</div>

### Check yourself

```a-quiz
1. A column is declared insurance_value INTEGER. Someone tries to store 'a fortune' in it. What happens?
a) It's stored as text and converted later
b) It's stored as 0
*c) The insert is refused — the data type is a constraint
> The column's data type is a constraint like any other, and it is checked on every insert.
```

<div class="touchpoint" data-label="Foreign keys"></div>

## Relationships: foreign keys

A **foreign key** links a child row to a parent row. The database guarantees every reference points at a record that actually exists — no orphans.

<div class="is302 lesson">
<div class="compare">
<div class="card no">
<h3>Without a FK</h3>
<table class="dtable">
<thead><tr><th>student</th><th>major</th></tr></thead>
<tbody>
<tr><td>Maya</td><td>IS</td></tr>
<tr class="bad"><td>Ava</td><td>ART</td></tr>
</tbody>
</table>
<div class="cap no">'ART' is not a real major code — stored anyway</div>
</div>
<div class="card yes">
<h3>With a FK</h3>
<table class="dtable">
<thead><tr><th>id</th><th>name</th><th>major (FK)</th></tr></thead>
<tbody>
<tr><td>1</td><td>Maya</td><td>IS</td></tr>
<tr><td>2</td><td>Jonas</td><td>ACC</td></tr>
</tbody>
</table>
<div class="cap yes">every row points at a real major code</div>
</div>
</div>
</div>

::: {.note}
> **Referential integrity, in action**
>
> With `student.major` referencing `major(code)`, inserting `(3, 'Ava', 'ART')` fails: *violates foreign key constraint — 'ART' is not a major.* No orphaned data. Not now, not ever.
:::

<div class="is302 lesson">
<div class="tryit" data-expect="ok">
<h3>Give artists their own table, and relate them</h3>
<div class="codewrap"><div class="codetools"><button class="copy-btn" type="button" aria-label="Copy code">Copy</button></div>
<pre class="codeblock"><span class="k">CREATE TABLE</span> artist (
  artist_id <span class="t">SERIAL</span> <span class="k">PRIMARY KEY</span>,
  name      <span class="t">VARCHAR(255)</span> <span class="k">NOT NULL</span>
);
&#32;
<span class="k">INSERT INTO</span> artist (artist_id, name) <span class="k">VALUES</span> (1, 'Munch');
&#32;
<span class="k">ALTER TABLE</span> art <span class="k">ADD COLUMN</span> artist_id <span class="t">INT</span> <span class="g">REFERENCES artist(artist_id)</span>;</pre></div>
<div class="callout ok"><span class="ico"></span><div class="body"><b>The relationship exists</b>
<p>Open <code>Schema</code>: <code>art.artist_id</code> now carries an <code>FK</code> badge and an arrow up to <code>artist</code>. The database knows these two tables are connected.</p></div></div>
</div>
<div class="tryit" data-expect="violates foreign key constraint">
<h3>Try to orphan a row</h3>
<div class="codewrap"><div class="codetools"><button class="copy-btn" type="button" aria-label="Copy code">Copy</button></div>
<pre class="codeblock"><span class="k">INSERT INTO</span> art (art_id, art_name, artist_id)
<span class="k">VALUES</span> (3, 'Water Lilies', 999);   <span class="c">-- FK violation: there is no artist 999</span></pre></div>
<div class="callout ok"><span class="ico"></span><div class="body"><b>The orphan is refused</b>
<p>The foreign key makes a broken reference impossible. The relationship stays valid for you, automatically.</p></div></div>
</div>
</div>

### Check yourself

```a-quiz
1. Which constraint stops you from linking art to an artist who doesn't exist?
a) NOT NULL on the artist column
b) A UNIQUE index on art_name
*c) A FOREIGN KEY referencing artist(artist_id)
> A foreign key forces every art row to point at an artist that exists.
```

## Why identity is not optional

An **entity** is a thing we can describe — a student, a song, an order. Its **attributes** are the properties that describe it — name, email, price. Entities with the same kinds of attributes form a **class** (a table).

| name | major | email |
| --- | --- | --- |
| Maya | IS | maya@byu.edu |
| Jonas | IS | jonas@byu.edu |
| Maya | IS | maya@byu.edu |

Two identical rows — which Maya is which?

If every attribute is identical, the entities are indistinguishable — they are the *exact same* entity. So a class allows no duplicates, which is exactly why you need a primary key.

**Goal:** feel the difference between data that can lie to you and data that can't.

## Using AI for basic design

::: {.tip}
> **Ask AI for**
>
> Syntax for creating a table once it's become busy work; suggested data types for your columns; and explanations for why it chose a constraint (or chose not to).
:::

::: {.caution}
> **Watch out**
>
> AI explanations sound confident even when wrong. It omits constraints your business rules require — because it doesn't know to ask — and it can miss foreign-key relationships entirely.
:::

You don't skip arithmetic just because you own a calculator. What you can build skyrockets once you understand what the calculator is doing.

## Today you learned

- Databases preserve the integrity of data better than spreadsheets
- How a primary key gives every row a unique identity
- How constraints — data types, `NOT NULL`, `UNIQUE`, `CHECK` — keep bad data out
- How a foreign key forces a valid relationship to data in another table

<blockquote class="with-portrait">
<img src="images/karl-maeser.jpg" alt="Portrait of Karl G. Maeser" width="539" height="495">
<div><p>"Be yourself, but always be your better self."</p><p>— Karl G. Maeser</p></div>
</blockquote>

## Earn Level 1

Show what you know, and Level 1 is yours. You can take the quiz as many times as you need.

<p><a class="assessment" data-level="1" href="images/quiz-why-databases.json">Take the Level 1 quiz</a></p>

<script>document.body.dataset.slug='why-databases';</script>
<script type="module" src="images/lab.js"></script>
<script type="module" src="images/sheet.js"></script>
<script type="module" src="images/copy.js"></script>
<script type="module" src="images/chapter-bar.js"></script>
<script type="module" src="images/sandbox-button.js"></script>
