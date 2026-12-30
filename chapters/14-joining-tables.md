---
_$_import: websql
---

::: {.learning} 
Learning Objectives

::: {.objectives}
1. Describe the basics of relational table design and why data is split across multiple tables.
2. Explain what a join is and why it is needed.
3. Use INNER JOIN and ON to create an equijoin (inner join) between two or more tables.
4. Describe the Cartesian product problem and how the join condition prevents it.
5. Recognize the older join syntax that uses the WHERE clause.
:::
:::

## Understanding Joins

One of SQL's most powerful features is the capability to join tables on-the-fly within data retrieval queries. Joins are one of the most important operations that you can perform using SQL SELECT, and a good understanding of joins and join syntax is an extremely important part of learning SQL.

Before you can effectively use joins, you must understand relational tables and the basics of relational database design. What follows is by no means complete coverage of the subject, but it should be enough to get you up and running.

## Understanding Relational Tables

The best way to understand relational tables is to look at a real-world example, one based on the museum database you've used in the lessons thus far.

Suppose you had a database table containing a list of works of art, with each work in its own row. The kind of information you would store with each work would include a name and style, along with information about the artist who created the work.

Now suppose that you had multiple works created by the same artist. Where would you store the artist information (things like the artist's name, nationality, and birth and death years)? You wouldn't want to store that data along with the works for several reasons:

- Because the artist information is the same for each work that artist created, repeating the information for each work is a waste of time and storage space.
- If artist information changes (for example, if an error in the artist's birth year is corrected), you would need to update every occurrence of the artist information.
- When data is repeated (that is, the artist information is used with each work), there is a high likelihood that the data will not be entered identically each time. Inconsistent data is extremely difficult to use in reporting.

The key here is that having multiple occurrences of the same data is never a good thing, and that principle is the basis for relational database design. Relational tables are designed so that information is split into multiple tables, one for each data type. The tables are related to each other through common values (and thus the relational in relational design).

In our example, you can create two tables — one for artist information and one for work information. The artist table contains all the artist information, one table row per artist, along with a unique identifier for each artist. This value, called a primary key, is the artist_id.

The work table stores only work information and no artist-specific information other than the artist_id (the artist table's primary key). This key relates the artist table to the work table, and using this artist_id enables you to use the artist table to find the details about the appropriate artist.

What does this do for you? Well, consider the following:

- Artist information is never repeated, and so time and space are not wasted.
- If artist information changes, you can update a single record, the one in the artist table. Data in related tables does not change.
- Because no data is repeated, the data used is obviously consistent, making data reporting and manipulation much simpler.

The bottom line is that relational data can be stored efficiently and manipulated easily. Because of this, relational databases scale far better than nonrelational databases.

::: {.term}
> **Scale** — Able to handle an increasing load without failing. A well-designed database or application is said to scale well.
:::

## Why Use Joins?

As just explained, breaking data into multiple tables enables more efficient storage, easier manipulation, and greater scalability. But these benefits come with a price.

If data is stored in multiple tables, how can you retrieve that data with a single SELECT statement?

The answer is to use a join. Simply put, a join is a mechanism used to associate, or join, tables within a SELECT statement (and thus the name join). By using a special syntax, you can join multiple tables so that a single set of output is returned, and the join associates the correct rows in each table on the fly.

::: {.note}
> **Using Interactive DBMS Tools.** Understand that a join is not a physical entity; in other words, it does not exist in the actual database tables. A join is created by the DBMS as needed, and it persists for the duration of the query execution. Many DBMSs provide graphical interfaces that can be used to define table relationships interactively. These tools can be invaluable in helping to maintain referential integrity. When you are using relational tables, it is important that only valid data is inserted into relational columns. Going back to the example, if an invalid artist_id is stored in the work table, those works would be inaccessible because they would not be related to any artist. To prevent this from occurring, you can instruct the database to only allow valid values (ones present in the artist table) in the artist_id column in the work table. Referential integrity means that the DBMS enforces data integrity rules. And these rules are often managed through DBMS provided interfaces.
:::

## Creating a Join

Creating a join is very simple. You must specify all the tables to be included and how they are related to each other. Suppose you want to list the full name of each artist along with the name and style of each of their works. You can use a chat with an AI assistant to create the SELECT statement that will do this:

::: {.ai-conversation prompt="Write a SQL statement to list the full_name of each artist along with the name and style of each work they created. The artist table and the work table are related through artist_id."}
> To combine data from both tables, you join them in the FROM clause with INNER JOIN and use an ON clause to match the artist_id in each table. Here's the SQL statement:
>
> ```sql
> SELECT full_name, name, work.style
> FROM artist
> INNER JOIN work ON artist.artist_id = work.artist_id;
> ```
>
> The FROM clause names both the artist and work tables. The ON clause tells the DBMS to only pair rows where the artist_id in the artist table matches the artist_id in the work table — in other words, to only pair each work with the artist who actually created it.
:::

**Try the SQL statement.**

```sql {.websql .data-art}
SELECT full_name, name, work.style
FROM artist
INNER JOIN work ON artist.artist_id = work.artist_id;
```

Let's take a look at the preceding code. The SELECT statement starts in the same way as all the statements you've looked at thus far, by specifying the columns to be retrieved. The big difference here is that one of the specified columns (full_name) is in one table, whereas the other two (name and style) are in another table.

Now look at the FROM clause. Unlike all the prior SELECT statements, this one has two tables listed in the FROM clause, artist and work, with the keywords INNER JOIN between them. These are the names of the two tables that are being joined in this SELECT statement. The tables are correctly joined with an ON clause that instructs the DBMS to match artist_id in the artist table with artist_id in the work table.

You'll notice that the columns are specified as `artist.artist_id` and `work.artist_id`. This fully qualified column name is required here because if you just specified artist_id, the DBMS cannot tell which artist_id column you are referring to. (There are two of them, one in each table.) The same is true of `work.style`, because the artist table has a style column too. As you can see, a single SELECT statement returns data from two different tables.

::: {.caution}
> **Fully Qualifying Column Names.** You must use the fully qualified column name (table and column separated by a period) whenever there is a possible ambiguity about which column you are referring to. Most DBMSs will return an error message if you refer to an ambiguous column name without fully qualifying it with a table name.
:::

The join you just used is called an equijoin — a join based on the testing of equality between two tables. This kind of join is also called an inner join.

::: {.tip}
> **INNER Is Optional.** In PostgreSQL, JOIN on its own means INNER JOIN, so `FROM artist JOIN work ON ...` is exactly the same join. You will see both forms.
:::

## The Importance of the Join Condition

It might seem strange that you have to spell out the join relationship yourself, but actually, there is a very good reason for this. Remember, when tables are joined in a SELECT statement, that relationship is constructed on the fly. Even when a foreign key connects two tables, the DBMS does not use it to decide how to join them. You have to do that yourself. When you join two tables, what you are actually doing is pairing every row in the first table with every row in the second table. The ON clause acts as a filter to only include rows that match the specified condition — the join condition. Without a join condition, every row in the first table will be paired with every row in the second table, regardless of whether they logically go together or not.

::: {.term}
> **Cartesian Product** — The results returned by a table relationship without a join condition. The number of rows retrieved will be the number of rows in the first table multiplied by the number of rows in the second table.
:::

To understand this, look at the following SELECT statement, which uses the keywords CROSS JOIN to join the tables without a condition:

```sql
SELECT full_name, name, work.style
FROM artist
CROSS JOIN work;
```

The artist table has 421 rows and the work table has several thousand rows, and the Cartesian product is seldom what you want. The data returned here would match every work with every artist, including works with the incorrect artist (and even artists with no works at all recorded). The result is so large that it can take your browser a long time to display, so count its rows instead:

```sql {.websql}
SELECT COUNT(*) AS number_of_rows
FROM artist
CROSS JOIN work;
```

The Cartesian product has about 1.8 million rows. The correct join you ran earlier has one row for each work, a little over 4,000.

::: {.caution}
> **Check the Join Condition.** PostgreSQL returns an error if you write INNER JOIN without a join condition, but it cannot tell whether the condition is the right one. Make sure your ON clauses are correct. An incorrect join condition will cause the DBMS to return incorrect data, and often far more of it than you want.
:::

::: {.tip}
> **Cross Joins.** Sometimes you'll hear the type of join that returns a Cartesian product referred to as a cross join.
:::

## Older Syntax You'll See

There is an older way to write an inner join. The following SELECT statement returns the exact same data as the first example in this lesson:

```sql {.websql}
SELECT full_name, name, work.style
FROM artist, work
WHERE artist.artist_id = work.artist_id;
```

The SELECT in the statement is the same, but the FROM clause is different. Here the tables are simply listed with a comma between them, and the join condition is specified in the WHERE clause instead of an ON clause. The actual condition is the same either way.

::: {.caution}
> **Don't Forget the WHERE Clause.** With this older syntax, nothing requires a join condition. If you leave out the WHERE clause, the DBMS returns the Cartesian product without any warning.
:::

::: {.note}
> **The "Right" Syntax.** Per the ANSI SQL specification, use of the INNER JOIN syntax is preferred over the older syntax. DBMSs support both formats, so take the time to understand both, but use INNER JOIN and ON in the statements you write. They keep the join conditions separate from the conditions that filter rows.
:::

## Joining Multiple Tables

SQL imposes no limit to the number of tables that may be joined in a SELECT statement. The basic rules for creating the join remain the same. Start with one table, and then add each additional table with its own INNER JOIN and ON clause. Suppose you want to list the subject, artist name, work title, and style for the work with work_id 526. You can use a chat with an AI assistant to create the SELECT statement that will do this:

::: {.ai-conversation prompt="Write a SQL statement to list the subject, artist full_name, work name, and style for the work with work_id 526. The subject table relates to the work table through work_id, and the work table relates to the artist table through artist_id."}
> This requires joining three tables: subject, work, and artist. Here's the SQL statement:
>
> ```sql
> SELECT subject.subject, full_name, name, work.style
> FROM subject
> INNER JOIN work ON subject.work_id = work.work_id
> INNER JOIN artist ON work.artist_id = artist.artist_id
> WHERE subject.work_id = 526;
> ```
>
> The FROM clause starts with subject and joins the other two tables to it. The first ON clause joins subject to work, and the second joins work to artist. The WHERE clause then filters the result down to just the rows related to work_id 526.
:::

**Try the SQL statement.**

```sql {.websql}
SELECT subject.subject, full_name, name, work.style
FROM subject
INNER JOIN work ON subject.work_id = work.work_id
INNER JOIN artist ON work.artist_id = artist.artist_id
WHERE subject.work_id = 526;
```

This example displays every subject recorded for the work with work_id 526, along with the artist's name, the work's title, and its style. Each subject is stored by its work_id, which refers to a work in the work table. The works are linked to the appropriate artist in the artist table by the artist_id, which is stored with each work record. The FROM clause here names the three tables, and the two ON clauses define the join conditions. A WHERE clause is then used to filter just the rows for work_id 526.

::: {.caution}
> **Performance Considerations.** DBMSs process joins at runtime, relating each table as specified. This process can become very resource intensive, so be careful not to join tables unnecessarily. The more tables you join, the more performance will degrade.
:::

::: {.caution}
> **Maximum Number of Tables in a Join.** While it is true that SQL itself has no maximum number of tables per join restriction, many DBMSs do indeed have restrictions. Refer to your DBMS documentation to determine what restrictions there are, if any.
:::

Sometimes a join needs a table whose columns never appear in the result. Suppose you want a list of the artists who created a work with the subject "Portraits." The names are in the artist table and the subjects are in the subject table, but nothing connects those two tables directly. The work table links them:

::: {.ai-conversation prompt="Write a SQL statement to find the full_name and nationality of every artist who created a work with the subject \"Portraits.\" The artist table relates to the work table through artist_id, and the work table relates to the subject table through work_id."}
> You can join the artist, work, and subject tables and filter on the subject in the WHERE clause. Here's the SQL statement:
>
> ```sql
> SELECT full_name, nationality
> FROM artist
> INNER JOIN work ON artist.artist_id = work.artist_id
> INNER JOIN subject ON work.work_id = subject.work_id
> WHERE subject.subject = 'Portraits';
> ```
>
> The two join conditions connect artist to work and work to subject. The WHERE clause filters the joined rows down to those with the subject "Portraits."
:::

**Try the SQL statement.**

```sql {.websql}
SELECT full_name, nationality
FROM artist
INNER JOIN work ON artist.artist_id = work.artist_id
INNER JOIN subject ON work.work_id = subject.work_id
WHERE subject.subject = 'Portraits';
```

Returning the data needed in this query requires the use of three tables, so two joins are used to connect them. The two ON clauses connect the tables, and the WHERE clause filters the data for the subject "Portraits." Notice that an artist's name appears once for each matching work, so an artist who created several portraits is listed several times. To list each artist only once, use SELECT DISTINCT.

::: {.tip}
> **It Pays to Experiment.** As you can see, there is often more than one way to perform any given SQL operation. And there is rarely a definitive right or wrong way. Performance can be affected by the type of operation, the DBMS being used, the amount of data in the tables, whether or not indexes and keys are present, and a whole slew of other criteria. Therefore, it is often worth experimenting with different selection mechanisms to find the one that works best for you.
:::

::: {.note}
> **Joined Column Names.** In all of the examples presented here, the columns being joined are named the same (artist_id in both artist and work, for example). Having identically named columns is not a requirement, and you'll often encounter databases that use different naming conventions. The museum database was designed this way to make the examples simpler and clearer.
:::

## Summary

Joins are one of the most important and powerful features in SQL, and using them effectively requires a basic understanding of relational database design. In this lesson, you learned some of the basics of relational database design as an introduction to learning about joins. You also learned how to use INNER JOIN and ON to create an equijoin (also known as an inner join), which is the most commonly used form of join, and how to recognize the older syntax that puts the join condition in the WHERE clause. In a later lesson, you'll learn how to create other types of joins.

<script type="module" src="images/chapter-bar.js"></script>
<script type="module" src="images/sandbox-button.js"></script>
