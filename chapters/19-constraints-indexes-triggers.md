---
_$_import: websql
---

::: {.learning} 
Learning Objectives

::: {.objectives}
1. Describe how constraints help enforce the rules of a well-designed database.
2. Use a `CHECK` constraint to enforce a custom business rule on a column's values.
3. Describe what a composite primary key is and when one is needed.
4. Describe what an index is, why it improves query performance, and what it costs in return.
5. Create single-column, multi-column, and unique indexes with `CREATE INDEX`, and remove them with `DROP INDEX`.
:::
:::

## Beyond Primary and Foreign Keys

The lesson on creating and manipulating tables introduced constraints — `NOT NULL`, `UNIQUE`, `PRIMARY KEY`, `FOREIGN KEY`, and `CHECK` — as the tools PostgreSQL gives you to keep bad data out of a table in the first place. Primary and foreign keys got most of the attention there, because they are the constraints every relational table needs. This lesson picks up where that one left off, rounding out `CHECK` constraints and composite primary keys, and then introduces indexes, which make your queries faster.

::: {.caution}
> **These Features Are Not Fully Portable.** Constraints and indexes are both supported by every major DBMS, but the exact syntax varies quite a bit from one to the next. Everything in this lesson is written specifically for PostgreSQL.
:::

## Enforcing Custom Rules with CHECK

Recall that a `CHECK` constraint defines a logical test that a column's value must pass before a row can be inserted or updated. Unlike `NOT NULL` or `UNIQUE`, which enforce one fixed rule, `CHECK` lets you write whatever rule your data actually needs.

Take the `work` table. It records the `width` and `height` of each work of art, but nothing so far stops a cataloguer from typing in a zero or a negative number by mistake. A `CHECK` constraint can close that gap:

```sql {.websql .data-art}
ALTER TABLE work
ADD CONSTRAINT work_dimensions_positive
CHECK (width > 0 AND height > 0);
```

From now on, any `INSERT` or `UPDATE` on `work` that tries to set `width` or `height` to zero or less is rejected before it ever reaches the table. Try it:

```sql {.websql}
UPDATE work
SET width = -10
WHERE work_id = 526;
```

This statement fails with a constraint violation error naming `work_dimensions_positive`, rather than silently storing an impossible measurement.

::: {.note}
> **CHECK Constraints Can't See Other Rows.** A `CHECK` constraint can only test the values within the row being written — it has no way to compare against other rows in the table, or against a different table entirely. `width > 0 AND height > 0` works because both values live on the same row. A rule that depends on another table needs a different tool, such as a foreign key.
:::

## Composite Primary Keys

The lesson on creating and manipulating tables mentioned that a primary key can sometimes span more than one column — a composite primary key — and showed the generic syntax for one. The `subject` table in this book's own database is a good real example of when you'd need it.

Each row in `subject` records one subject depicted in a work, linked back to `work` by `work_id`. A single work can depict more than one subject — a painting of a busy square in the snow could be recorded with both "Marketplace" and "Winter Landscape" as subjects. A plain primary key on `work_id` alone would refuse to let a second subject row reference the same work, which rules out `work_id` alone as the primary key. What actually makes each row of `subject` unique is the *combination* of `work_id` and `subject`, so its primary key is made up of both columns. If the table had been created without that key, you could add it like this:

```sql
ALTER TABLE subject
ADD CONSTRAINT subject_pkey
PRIMARY KEY (work_id, subject);
```

This key allows as many rows per `work_id` as a work has subjects, while refusing to store the exact same `work_id`/`subject` pair twice. The book's database already has it. The work with `work_id` 526 is already recorded with the subject "Portraits," so try adding the same pair again:

```sql {.websql}
INSERT INTO subject (work_id, subject)
VALUES (526, 'Portraits');
```

This statement fails with an error naming `subject_pkey`, the table's primary key.

::: {.tip}
> **Checking Whether a Table Already Has a Primary Key.** Before adding a primary key to an existing table, it's worth checking whether one is already there — attempting to add a second primary key to a table results in an error. You can see a table's current constraints, primary keys included, with `\d subject` in `psql`, or by querying the `information_schema.table_constraints` view.
:::

## Understanding Indexes

Every query you've written so far has worked correctly regardless of how many rows a table holds. But correctness and speed are two different things. Consider a query used earlier in this book:

```sql {.websql}
SELECT full_name, nationality, style
FROM artist
WHERE nationality = 'French';
```

Without any help, PostgreSQL has to check the `nationality` value of every single row in `artist` to find the French ones — a sequential scan. On a table with a few hundred rows, that's instant. On a table with tens of millions, it's not.

::: {.term}
> **Index** — A separate, ordered structure the DBMS maintains alongside a table, used to look up rows quickly by the value of one or more columns, without having to scan the entire table.
:::

You've actually already been relying on an index without knowing it: the lesson on creating and manipulating tables noted that PostgreSQL automatically builds an index on every primary key, which is why looking a row up by its primary key is fast even on a huge table. Indexes are that same idea, made available for any column (or combination of columns) you choose.

::: {.tip}
> **An Index Is Like a Book's Index.** The name is not a coincidence. Rather than flipping through every page of a book looking for a topic, you check the index at the back, which is already sorted, and jump straight to the right page. A database index works the same way, keeping a sorted copy of a column's values, each one paired with a pointer to where the full row actually lives.
:::

### The Cost of Indexes

Indexes aren't free, which is why PostgreSQL doesn't simply index every column on every table automatically.

- An index takes up disk space of its own, separate from the table it indexes.
- Every `INSERT`, `UPDATE`, or `DELETE` on the table must also update every index defined on it, which makes writes slower.
- Too many indexes on a heavily written table can slow it down more than the indexes speed up reads.

::: {.caution}
> **Index the Columns You Actually Query.** A good candidate for an index is a column frequently used in a `WHERE` clause, a `JOIN` condition, or an `ORDER BY` clause on a large table — not just any column that seems important. Adding an index to a column you rarely filter or sort on gains you nothing and still costs you on every write.
:::

### Creating Indexes

Indexes are created with the `CREATE INDEX` statement:

```sql {.websql}
CREATE INDEX indexname
ON tablename (column1, column2, ...);
```

Say the `artist` table has grown large, and queries filtering by `nationality` — like the one at the start of this section — have gotten noticeably slower. You can use a chat with an AI assistant to write the statement that adds an index:

::: {.ai-conversation prompt="Write a SQL statement to create an index on the nationality column of the artist table."}
> You use `CREATE INDEX`, naming the index and specifying the table and column it covers. Here's the SQL statement:
>
> ```sql
> CREATE INDEX idx_artist_nationality
> ON artist (nationality);
> ```
>
> This creates an index named idx_artist_nationality that PostgreSQL will consult automatically whenever a query filters or sorts on the nationality column, instead of scanning every row in artist.
:::

**Try the SQL statement.**

```sql {.websql}
CREATE INDEX idx_artist_nationality
ON artist (nationality);
```

::: {.tip}
> **Naming Indexes.** PostgreSQL doesn't require any particular naming convention, but `idx_tablename_columnname` (as used above) is a common one — it makes an index's purpose obvious at a glance, and keeps it from being confused with a table or constraint name.
:::

You are not limited to a single column. A multi-column index is useful when queries regularly filter or join on more than one column together. The `work` table, for example, is frequently joined to both `artist` and `museum` at once:

```sql {.websql}
CREATE INDEX idx_work_artist_museum
ON work (artist_id, museum_id);
```

Finally, `CREATE UNIQUE INDEX` builds an index that also enforces uniqueness, which is exactly what happens behind the scenes whenever you add a `UNIQUE` constraint. The two statements below are equivalent — pick whichever reads more clearly to you:

```sql {.websql}
ALTER TABLE museum
ADD CONSTRAINT museum_name_unique UNIQUE (name);

CREATE UNIQUE INDEX idx_museum_name
ON museum (name);
```

::: {.note}
> **Constraints and Indexes Overlap on Purpose.** This is why the `UNIQUE` constraint was introduced back in the lesson on creating and manipulating tables, well before indexes came up: a `UNIQUE` constraint *is*, under the hood, a unique index plus a rule that rejects any write that would violate it. A plain (non-unique) index, like the one added to `artist.nationality` above, has no such rule — it exists purely for speed and never rejects a write.
:::

### Seeing Whether an Index Is Used

PostgreSQL lets you check whether a query actually uses an index with the `EXPLAIN` statement, which shows the query plan the DBMS intends to run, without running the query itself:

```sql {.websql}
EXPLAIN SELECT full_name, nationality, style
FROM artist
WHERE nationality = 'French';
```

On a small table like this book's `artist` table, PostgreSQL may still choose a `Seq Scan` (sequential scan) even with the index in place — for a handful of rows, scanning the whole table can be cheaper than consulting an index. If the plan instead mentions a scan using `idx_artist_nationality` (an `Index Scan` or a `Bitmap Index Scan`), PostgreSQL plans to use the index rather than reading every row. On a table large enough for the index to pay off, that is what you would expect to see.

::: {.tip}
> **EXPLAIN ANALYZE.** `EXPLAIN` alone estimates a plan without running the query. Adding `ANALYZE` (`EXPLAIN ANALYZE ...`) actually runs it and reports real timings alongside the plan, which is more useful once you're comparing performance rather than just checking which plan PostgreSQL intends to use.
:::

### Removing Indexes

An index that isn't earning its keep can be removed with `DROP INDEX`:

```sql {.websql}
DROP INDEX idx_work_artist_museum;
```

::: {.note}
> **Other Index Types.** Every index in this lesson is PostgreSQL's default: a B-tree index, well suited to the equality and range comparisons used in most `WHERE` clauses. PostgreSQL also supports several specialized index types — `GIN` for indexing values inside `JSONB` columns or arrays, `GiST` for geometric and full-text data, and others — that go well beyond what this lesson covers. Consult the PostgreSQL documentation if you find yourself indexing anything other than ordinary scalar columns.
:::

## Summary

In this lesson, you extended what you already knew about constraints with `CHECK`, used to enforce custom rules a `NOT NULL` or `UNIQUE` constraint can't express, and with composite primary keys, used when no single column can uniquely identify a row on its own. You then learned about indexes: separate structures the DBMS maintains to speed up lookups on columns you frequently filter, join, or sort on, at the cost of extra storage and slower writes, created with `CREATE INDEX` and removed with `DROP INDEX`. Constraints and indexes are both substantial topics in their own right, and this lesson has only introduced them — refer to the PostgreSQL documentation for the fuller picture.

<script type="module" src="images/chapter-bar.js"></script>
<script type="module" src="images/sandbox-button.js"></script>
