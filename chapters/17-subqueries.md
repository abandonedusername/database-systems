---
_$_import: websql
---

::: {.learning} 
Learning Objectives

::: {.objectives}
1. Describe what a subquery is and how it is used.
2. Use a subquery in a WHERE clause to filter a query based on the results of another query.
3. Use a subquery as a calculated field to summarize related data for each row of a query result.
4. Recognize and write a correlated subquery.
5. Use a subquery in a FROM clause, and rewrite it as a common table expression (CTE) using WITH.
6. Explain why NOT IN returns no rows when a subquery returns a NULL value, and how to avoid the problem.
:::
:::

## Understanding Subqueries

SELECT statements are SQL queries. All of the SELECT statements you have seen thus far in this book are simple queries — single statements retrieving data from one database table, or from several tables joined together.

::: {.term}
> **Query** — Any SQL statement. However, the term is usually used to refer to SELECT statements.
:::

SQL also enables you to create subqueries — queries that are embedded into other queries. Why would you want to do this? The best way to understand this concept is to look at a couple of examples.

## Filtering by Subquery

The museum database used throughout this book is a relational database. Works of art are stored in the work table. Each work is linked to the artist who created it (through artist_id) and the museum where it is displayed (through museum_id). The subject table stores one row for every subject depicted in a work, linked back to the work table through work_id. The work table does not store the artist's name or nationality directly — it only stores an artist_id. The actual artist information is stored in the artist table.

Now suppose you wanted a list of all the artists who have created a work with the subject "Portraits." What would you have to do to retrieve this information? Here are the steps:

1. Retrieve the work_id of all works with a subject of "Portraits."
2. Retrieve the artist_id of all the artists who created the works listed in the work_ids returned in the previous step.
3. Retrieve the artist information for all the artist_ids returned in the previous step.

Each of these steps can be executed as a separate query. By doing so, you use the results returned by one SELECT statement to populate the WHERE clause of the next SELECT statement.

You can also use subqueries to combine all three queries into one single statement.

The first SELECT statement should be self-explanatory by now. It retrieves the work_id column for all subject entries with a subject of "Portraits." The output lists the works containing this subject:

```sql {.websql .data-art}
SELECT work_id
FROM subject
WHERE subject = 'Portraits';
```

Now that we know which works have the subject "Portraits," the next step is to retrieve the artist IDs associated with those works. Take just two of them for now, work_id 526 and 1382. You can create a SELECT statement as follows:

```sql {.websql}
SELECT artist_id
FROM work
WHERE work_id IN (526, 1382);
```

Now, combine the two queries by turning the first (the one that returned the work IDs) into a subquery. Look at the following SELECT statement:

```sql {.websql}
SELECT artist_id
FROM work
WHERE work_id IN (SELECT work_id
                  FROM subject
                  WHERE subject = 'Portraits');
```

A subquery like this one is processed starting with the innermost SELECT statement and working outward. When the preceding SELECT statement is processed, the DBMS actually performs two operations.

It first runs the following subquery:

```sql {.websql}
SELECT work_id FROM subject WHERE subject = 'Portraits'
```

That query returns the work IDs for every work with the subject "Portraits." Those values are then passed to the WHERE clause of the outer query in the comma-delimited format required by the IN operator. The outer query now becomes the following, with the full list of work IDs in place of the two shown here:

```sql {.websql}
SELECT artist_id FROM work WHERE work_id IN (526, 1382)
```

As you can see, the subquery does the same job as the hard-coded WHERE clause above, but it supplies every matching work ID, and you don't have to copy any of them by hand.

::: {.tip}
> **Formatting Your SQL.** SELECT statements containing subqueries can be difficult to read and debug, especially as they grow in complexity. Breaking up the queries over multiple lines and indenting the lines appropriately, as shown here, can greatly simplify working with subqueries.
:::

You now have the IDs of all the artists who created a work with the subject "Portraits." The next step is to retrieve the artist information for each of those artist IDs. You can use a chat with an AI assistant to write the full, combined SELECT statement:

::: {.ai-conversation prompt="Write a SQL statement to list the full_name and nationality of every artist who has created a work of art with the subject \"Portraits.\" Use a nested subquery rather than hard-coded IDs."}
> To do this, you need three levels of query: one to find the work IDs with the subject "Portraits," one to find the artist IDs for those works, and one to look up the artist information for those artist IDs. Here's the SQL statement:
>
> ```sql
> SELECT full_name, nationality
> FROM artist
> WHERE artist_id IN (SELECT artist_id
>                     FROM work
>                     WHERE work_id IN (SELECT work_id
>                                       FROM subject
>                                       WHERE subject = 'Portraits'));
> ```
>
> The innermost subquery finds every work_id with the subject "Portraits." The middle subquery uses those work IDs to find the artist_id of the artist who created each one. The outer query then looks up the full_name and nationality of each of those artists.
:::

**Try the SQL statement.**

```sql {.websql}
SELECT full_name, nationality
FROM artist
WHERE artist_id IN (SELECT artist_id
                    FROM work
                    WHERE work_id IN (SELECT work_id
                                      FROM subject
                                      WHERE subject = 'Portraits'));
```

To execute this SELECT statement, the DBMS had to actually perform three SELECT statements. The innermost subquery returned a list of work IDs that were then used as the WHERE clause for the subquery above it. That subquery returned a list of artist IDs that were used as the WHERE clause for the top-level query. The top-level query actually returned the desired data.

As you can see, using subqueries in a WHERE clause enables you to write extremely powerful and flexible SQL statements. There is no limit imposed on the number of subqueries that can be nested, although in practice you will find that performance will tell you when you are nesting too deeply.

::: {.caution}
> **Single Column Only.** A subquery used with IN can only retrieve a single column. The same is true of a scalar subquery, which is one that supplies a single value, such as the value after an equal sign or a calculated field. A scalar subquery must also return no more than one row. Breaking either rule will return an error. A subquery in a FROM clause, covered later in this lesson, can retrieve as many columns as you need.
:::

::: {.caution}
> **Subqueries and Performance.** The code shown here works, and it achieves the desired result. However, using subqueries is not always the most efficient way to perform this type of data retrieval. In the lesson on joining tables, you answered this same question with two joins. That version lists an artist once for each matching work, while this one lists each artist only once.
:::

## Using Subqueries as Calculated Fields

Another way to use subqueries is in creating calculated fields. Suppose you wanted to display the total number of works created by every artist in your artist table. Works of art are stored in the work table along with the appropriate artist_id.

To perform this operation, follow these steps:

1. Retrieve the list of artists from the artist table.
2. For each artist retrieved, count the number of associated works in the work table.

As you learned in previous lessons, you can use SELECT COUNT(*) to count rows in a table, and by providing a WHERE clause to filter a specific artist_id, you can count just that artist's works. For example, the following code counts the number of works created by the artist Pierre-Auguste Renoir (artist_id 500):

```sql {.websql}
SELECT COUNT(*) AS number_of_works
FROM work
WHERE artist_id = 500;
```

To perform that COUNT(*) calculation for each artist, use COUNT(*) as a subquery. Look at the following code:

```sql {.websql}
SELECT full_name,
       nationality,
       (SELECT COUNT(*)
        FROM work
        WHERE work.artist_id = artist.artist_id) AS number_of_works
FROM artist
ORDER BY full_name;
```

This SELECT statement returns three columns for every artist in the artist table: full_name, nationality, and number_of_works. number_of_works is a calculated field that is set by a subquery that is provided in parentheses. That subquery is executed once for every artist retrieved. If there are 421 artists in the artist table, the subquery is executed 421 times.

The WHERE clause in the subquery is a little different from the WHERE clauses used previously because it uses fully qualified column names; instead of just a column name (artist_id), it specifies the table and the column name (as `work.artist_id` and `artist.artist_id`). The following WHERE clause tells SQL to compare the artist_id in the work table to the one currently being retrieved from the artist table:

```
WHERE work.artist_id = artist.artist_id
```

This syntax — the table name and the column name separated by a period — must be used whenever there is possible ambiguity about column names. In this example, there are two artist_id columns, one in artist and one in work. Without fully qualifying the column names, the DBMS assumes you are comparing the artist_id in the work table to itself. Because:

```
SELECT COUNT(*) FROM work WHERE artist_id = artist_id
```

will always return the total number of works in the work table (the condition is true for every row), the results will not be what you expected:

```sql {.websql}
SELECT full_name,
       nationality,
       (SELECT COUNT(*)
        FROM work
        WHERE artist_id = artist_id) AS number_of_works
FROM artist
ORDER BY full_name;
```

Although subqueries are extremely useful in constructing this type of SELECT statement, care must be taken to properly qualify ambiguous column names.

::: {.caution}
> **Fully Qualified Column Names.** You just saw a very important reason to use fully qualified column names. Without the extra specificity, the wrong results were returned because the DBMS misunderstood what you intended. Sometimes the ambiguity caused by the presence of conflicting column names will actually cause the DBMS to throw an error. For example, this might occur if your WHERE or ORDER BY clause specified a column name that was present in multiple tables. A good rule is that if you are ever working with more than one table in a SELECT statement, then use fully qualified column names to avoid any and all ambiguity.
:::

::: {.tip}
> **Subqueries May Not Always Be the Best Option.** As explained earlier in this lesson, although the sample code shown here works, it is often not the most efficient way to perform this type of data retrieval. In the lesson on advanced joins, you counted each artist's works with a join and GROUP BY instead.
:::

## Correlated Subqueries

The subquery that counted each artist's works has a name: it is a correlated subquery. It refers to a column of the outer query (`artist.artist_id`), so it can't be run by itself, and its answer depends on which row of the outer query is being processed.

::: {.term}
> **Correlated Subquery** — A subquery that refers to a column of the outer query. It is evaluated once for each row the outer query processes.
:::

The nested subqueries you used with IN are not correlated. You could run each of them alone, and each needs to be evaluated only once.

A correlated subquery can also be used in a WHERE clause. Suppose you want to list the works that are wider than the average width of works by the same artist. The average is different for each artist, so the subquery has to know which artist's work is being tested:

```sql {.websql}
SELECT w.name, w.artist_id, w.width
FROM work AS w
WHERE w.width > (SELECT AVG(work.width)
                 FROM work
                 WHERE work.artist_id = w.artist_id);
```

Both queries use the work table, so the outer one is given the alias w. For each work in the outer query, the subquery calculates the average width for that work's artist, and the work is kept only if it is wider.

::: {.caution}
> **Correlated Subqueries and Performance.** Because a correlated subquery is evaluated once for each row of the outer query, it can be slow on large tables. If one takes too long, try writing the query with a join or a common table expression, described below.
:::

## Avoiding the NOT IN Trap

You can use NOT IN with a subquery to find rows that do not match a list. But there is a trap: if the subquery returns even one NULL value, NOT IN returns no rows at all, and there is no error message.

For example, suppose you want to list the museums whose city does not share its name with a state in the museum table. The state column is NULL for many of the museums outside the United States:

```sql {.websql}
SELECT name, city
FROM museum
WHERE city NOT IN (SELECT state
                   FROM museum);
```

This statement returns nothing, even though most of the museums should be listed. To keep a row, NOT IN must establish that its city is different from every value in the list. A NULL value is unknown, so the DBMS can't say whether the city is different from it, and no row passes the test.

To fix the problem, filter the NULL values out of the subquery:

```sql {.websql}
SELECT name, city
FROM museum
WHERE city NOT IN (SELECT state
                   FROM museum
                   WHERE state IS NOT NULL);
```

Now the statement returns every museum except the ones in New York.

::: {.tip}
> **NOT EXISTS.** Another way to avoid the trap is NOT EXISTS, which tests whether a correlated subquery returns no rows. NULL values in the list do not affect it. For example, `SELECT full_name FROM artist WHERE NOT EXISTS (SELECT * FROM work WHERE work.artist_id = artist.artist_id);` lists the artists who have no works recorded.
:::

## Using Subqueries in the FROM Clause

The result of a SELECT statement has rows and columns, just like a table. This means that you can put a subquery in the FROM clause and query its result as though it were a table. A subquery used this way is often called a derived table.

This is useful when you need to summarize data that has already been summarized. Suppose you want to know the average number of works per artist. You can't write `AVG(COUNT(*))`, because aggregate functions can't be nested. Instead, count each artist's works in a subquery, and then average those counts in the outer query:

```sql {.websql}
SELECT AVG(num_works) AS average_works
FROM (SELECT artist_id, COUNT(*) AS num_works
      FROM work
      GROUP BY artist_id) AS artist_count;
```

The subquery returns one row per artist, with two columns. The outer query then uses num_works like any other column. Artists with no works are not in the work table, so they are not part of this average.

::: {.tip}
> **Name Your Derived Tables.** Give every subquery in a FROM clause an alias, such as artist_count above. Some versions of PostgreSQL require it, and it lets you refer to the subquery's columns by their full names.
:::

## Common Table Expressions

As subqueries grow, they become hard to read, because you have to start from the inside and work out. A common table expression (CTE) lets you write the subquery first and give it a name, using the keyword WITH.

::: {.term}
> **Common Table Expression (CTE)** — A named query result, defined with the keyword WITH at the beginning of a statement, that can be used like a table in the rest of that statement.
:::

Here is the previous example written with a CTE:

```sql {.websql}
WITH artist_count AS (
    SELECT artist_id, COUNT(*) AS num_works
    FROM work
    GROUP BY artist_id
)
SELECT AVG(num_works) AS average_works
FROM artist_count;
```

The result is the same, but the steps now read from top to bottom: first count the works of each artist, and then average the counts. The name artist_count exists only while this statement runs.

You can define more than one CTE by separating them with commas. In the lesson on advanced joins, joining the work and museum_hours tables in one query inflated the totals for each museum. The solution is to summarize each table in its own CTE and then join the summaries:

```sql {.websql}
WITH work_summary AS (
    SELECT museum_id, COUNT(*) AS num_works, SUM(width * height) AS total_area
    FROM work
    GROUP BY museum_id
),
hours_summary AS (
    SELECT museum_id, COUNT(*) AS days_open
    FROM museum_hours
    GROUP BY museum_id
)
SELECT museum.name, work_summary.num_works, work_summary.total_area, hours_summary.days_open
FROM museum
INNER JOIN work_summary ON museum.museum_id = work_summary.museum_id
INNER JOIN hours_summary ON museum.museum_id = hours_summary.museum_id
ORDER BY museum.museum_id;
```

Each CTE has only one row per museum, so the joins don't repeat anything. The Museum of Modern Art is back to 51 works and seven days.

## Summary

In this lesson, you learned what subqueries are and how to use them. The most common uses for subqueries are in WHERE clause IN operators and for populating calculated columns. You saw examples of both of these types of operations. You also learned what makes a subquery correlated, how a NULL value can cause NOT IN to return no rows, and how to use a subquery in a FROM clause or write it as a common table expression using WITH.

## Show what you know

Write the queries yourself. This assignment opens in Canvas, so you need to be enrolled in IS 302. Work through the exercises, then choose **Submit to Canvas** at the bottom of the page. You can submit up to two times, and Canvas keeps your better score.

<p><a class="assessment" data-label="Graded exercises" href="https://byu.instructure.com/courses/41829/assignments/1596348" target="_blank" rel="noopener">Open the graded exercises in Canvas</a></p>

<script type="module" src="images/chapter-bar.js"></script>
<script type="module" src="images/sandbox-button.js"></script>
