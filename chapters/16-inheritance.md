---
_$_import: a-quiz
---

<link rel="stylesheet" href="images/chapter-bar.css">
<div class="chapter-level">Level 16 Proficiency</div>

In a class diagram, a box is a set of things and a line is a relationship between two sets. So far the two sets have been different kinds of things: artists and paintings, customers and orders. Sometimes one set sits entirely *inside* the other. Every student is a person. Every guardian is a person. This chapter shows how to draw that, how to build it in PostgreSQL, and how to handle a close cousin: things that are *part of* other things.

::: {.learning}
Learning Objectives

::: {.objectives}
1. Recognize an **inheritance** ("is a") relationship and draw it in a class diagram
2. Label a set of subclasses as **disjoint** or **overlapping**, and **complete** or **incomplete**
3. Implement a subclass with a primary key that is also a foreign key
4. Tell **aggregation** ("can be a part of") from **composition** ("is a part of")
5. Choose `ON DELETE SET NULL` or `ON DELETE CASCADE` to match
:::
:::

<link rel="stylesheet" href="images/is302.css">

## Sets inside sets

Picture everyone in a small town as one set: *Person*. Some of them are guardians. Circle the guardians and you have a second set, and everyone in it is still in the first one. *Guardian* is a **subclass** of *Person*, and *Person* is the **superclass**.

The label on this kind of relationship is always the same: **is a**. A guardian *is a* person. It only reads one way, because plenty of people are not guardians.

The cardinalities are always the same too:

- **A person is a guardian zero or one times (0..1).** Nobody has to be a guardian. And you only get the title once, no matter how many children you have. The number of children is a different fact, stored somewhere else.
- **A guardian is a person exactly once (1..1).** That is what a subset means. Nothing can be in the subclass without also being in the superclass.

Because the label and the cardinalities never change, nobody writes them out. An open triangle pointing at the superclass says all of it.

## The rake and its label

A superclass can have several subclasses. Instead of drawing a separate arrow for each, join them into one shape, often called a **rake**. Every class on the rake is a subset of the class the triangle points to.

![Guardian and Child are both subclasses of Person.](images/inheritance-person.svg){#fig:w3kd}

The label in [@fig:w3kd] is not the name of the relationship. The triangle already says "is a." The label answers two questions about the subsets:

| Question | If yes | If no |
| --- | --- | --- |
| Can one thing be in more than one of these subclasses? | **overlapping** | **disjoint** |
| Is everything in the superclass in at least one of them? | **complete** | **incomplete** |

In this town no guardian is also a child, so the subsets are *disjoint*. Some people are neither, so they are *incomplete*.

A rake gets one label no matter how many classes hang from it. If even one thing is allowed to be in two of the subclasses, the whole rake is overlapping.

Notice that these labels describe *your database*, not the whole world. A rake is complete when it covers everything you have decided to keep track of.

### Check yourself

```a-quiz
1. A clinic's Person class has the subclasses Partner, Employee, Patient, and Home_Caregiver. An employee may also be a patient. Everyone the clinic tracks is at least one of the four. How should the rake be labeled?
a) disjoint, complete
*b) overlapping, complete
c) overlapping, incomplete
d) disjoint, incomplete
> One allowed overlap makes the whole rake overlapping, and nobody is left out of the four, so it is complete.
```

## Why bother with subclasses?

You could put everyone in one big table, or give each kind of person a separate table. Subclasses beat both for two reasons.

**Shared facts are stored in one place.** Patients and employees both have names, birth dates, and phone numbers. Put whatever they share in the superclass, and put only what is unique to each kind in its subclass. One big table would instead leave a blank `wage` on every patient, and sooner or later someone would fill one in by mistake.

**A relationship can belong to just one subclass.** Suppose the clinic keeps track of each patient's primary care physician, and has no business knowing that about its employees. Draw the line to *Patient*, not to *Person*, and the design itself rules it out.

![Only patients have a primary care physician.](images/inheritance-patient.svg){#fig:r8tz}

### Check yourself

```a-quiz
1. In the clinic diagram, is there any way for an employee to have a primary care physician on record?
a) No, because the line does not touch Employee
*b) Yes, if that employee is also a patient
c) Yes, because every employee is a person
> The rake is overlapping, so one person can be in both subsets. If the clinic does not want that, the rake should say disjoint.
```

## Practice: model a university

Interview someone long enough and you can boil the answers down to a paragraph like this one. Sketch the class diagram for it before you open the answer.

> At the university, there are two kinds of people: students and employees. Students have a GPA and a date admitted. Employees have a date hired. All people have a first name and a last name. There are two kinds of employees: faculty and staff. Faculty have a terminal degree and the institution where they earned it. Each member of the staff has a job title. Employees can be students at the same time, but faculty cannot also be staff.

<details class="sketch-answer">
<summary>Show one answer</summary>
<img src="images/inheritance-university.svg" alt="Class diagram. Student and Employee are subclasses of Person, overlapping and complete. Faculty and Staff are subclasses of Employee, disjoint and complete." width="760" height="520">
<p>What the subclasses share moves up to <em>Person</em>. The first rake is <strong>overlapping</strong> because an employee can be a student, and <strong>complete</strong> because there are only two kinds of people. <em>Employee</em> has a rake of its own: a subset of a subset is perfectly fine. That one is <strong>disjoint</strong> and <strong>complete</strong>.</p>
</details>

<style>
.sketch-answer { border: 1px solid #c9d3e3; border-radius: 8px; padding: .75rem 1rem; margin: 1rem 0; }
.sketch-answer summary { cursor: pointer; font-weight: 600; }
.sketch-answer img { display: block; max-width: 100%; height: auto; margin: 1rem auto; }
</style>

## Building it in PostgreSQL

The rule for implementing inheritance is short:

::: {.tip}
> **The rule**
>
> Put the primary key of the superclass into the subclass, renaming it if you like, **and** make it the primary key of the subclass.
:::

In other relationships, a foreign key sits beside the table's own primary key. Here one column does both jobs. The student *is* the person, so both rows carry the same number.

<div class="is302 lesson">
<div class="tryit" data-expect="ok">
<h3>Create the superclass</h3>
<p>Only what everyone shares goes here.</p>
<div class="codewrap"><div class="codetools"><button class="copy-btn" type="button" aria-label="Copy code">Copy</button></div>
<pre class="codeblock"><span class="k">DROP TABLE IF EXISTS</span> person, student, employee, faculty, staff <span class="k">CASCADE</span>;
&#32;
<span class="k">CREATE TABLE</span> person (
  person_id   <span class="t">SERIAL</span> <span class="k">PRIMARY KEY</span>,
  first_name  <span class="t">VARCHAR(20)</span>,
  last_name   <span class="t">VARCHAR(30)</span> <span class="k">NOT NULL</span>
);
&#32;
<span class="k">INSERT INTO</span> person (first_name, last_name)
<span class="k">VALUES</span> ('Ada', 'Reyes'), ('Ben', 'Okafor'), ('Chloe', 'Larsen');
&#32;
<span class="k">SELECT</span> * <span class="k">FROM</span> person;</pre></div>
<div class="callout ok"><span class="ico"></span><div class="body"><b>Three people</b>
<p>PostgreSQL numbered them 1, 2, and 3. Those numbers are about to appear in the subclasses.</p></div></div>
</div>
<div class="tryit" data-expect="ok">
<h3>Create the subclasses</h3>
<p>Look at each primary key. There is no <code>SERIAL</code>, because the number comes from the superclass.</p>
<div class="codewrap"><div class="codetools"><button class="copy-btn" type="button" aria-label="Copy code">Copy</button></div>
<pre class="codeblock"><span class="k">CREATE TABLE</span> student (
  student_id     <span class="t">INTEGER</span> <span class="k">PRIMARY KEY</span> <span class="k">REFERENCES</span> person (person_id),
  gpa            <span class="t">NUMERIC(3,2)</span>,
  date_admitted  <span class="t">DATE</span>
);
&#32;
<span class="k">CREATE TABLE</span> employee (
  employee_id  <span class="t">INTEGER</span> <span class="k">PRIMARY KEY</span> <span class="k">REFERENCES</span> person (person_id),
  date_hired   <span class="t">DATE</span>
);
&#32;
<span class="k">INSERT INTO</span> student  <span class="k">VALUES</span> (1, 3.95, '2025-08-30'), (2, 3.40, '2024-08-30');
<span class="k">INSERT INTO</span> employee <span class="k">VALUES</span> (2, '2026-01-05'), (3, '2019-07-01');</pre></div>
<div class="callout ok"><span class="ico"></span><div class="body"><b>One column, two jobs</b>
<p>Press <strong>Schema</strong>. <code>student_id</code> is both the primary key of <code>student</code> and a foreign key to <code>person</code>.</p></div></div>
</div>
<div class="tryit" data-expect="violates foreign key constraint">
<h3>Try to add a student who is not a person</h3>
<div class="codewrap"><div class="codetools"><button class="copy-btn" type="button" aria-label="Copy code">Copy</button></div>
<pre class="codeblock"><span class="k">INSERT INTO</span> student <span class="k">VALUES</span> (99, 4.00, '2026-08-30');</pre></div>
<div class="callout ok"><span class="ico"></span><div class="body"><b>Refused</b>
<p>There is no person 99. The foreign key enforces the 1..1 side: nothing can be in the subclass without being in the superclass.</p></div></div>
</div>
<div class="tryit" data-expect="duplicate key value violates unique constraint">
<h3>Try to make one person a student twice</h3>
<div class="codewrap"><div class="codetools"><button class="copy-btn" type="button" aria-label="Copy code">Copy</button></div>
<pre class="codeblock"><span class="k">INSERT INTO</span> student <span class="k">VALUES</span> (1, 2.10, '2026-08-30');</pre></div>
<div class="callout ok"><span class="ico"></span><div class="body"><b>Refused again</b>
<p>The primary key enforces the 0..1 side: a person can be a student once at most.</p></div></div>
</div>
<div class="tryit" data-expect="ok">
<h3>Put a whole student back together</h3>
<p>The name is in one table and the GPA is in another. Because they share a key, a join lines them up.</p>
<div class="codewrap"><div class="codetools"><button class="copy-btn" type="button" aria-label="Copy code">Copy</button></div>
<pre class="codeblock"><span class="k">SELECT</span> p.person_id, p.first_name, p.last_name, s.gpa, e.date_hired
<span class="k">FROM</span> person p
  <span class="k">LEFT JOIN</span> student  s <span class="k">ON</span> s.student_id  = p.person_id
  <span class="k">LEFT JOIN</span> employee e <span class="k">ON</span> e.employee_id = p.person_id
<span class="k">ORDER BY</span> p.person_id;</pre></div>
<div class="callout ok"><span class="ico"></span><div class="body"><b>Overlapping, in practice</b>
<p>Ben has both a GPA and a hire date. He is person 2, student 2, and employee 2: one person in two subsets.</p></div></div>
</div>
</div>

### Check yourself

```a-quiz
1. Why does student_id have no SERIAL?
a) SERIAL cannot be used on a primary key
b) Students are not numbered
*c) Its value must match a person_id that already exists
> The student and the person are the same entity, so the subclass reuses the number the superclass handed out.
```

## What about disjoint?

The university said faculty cannot also be staff. Does the database know that?

<div class="is302 lesson">
<div class="tryit" data-expect="ok">
<h3>Make one person both faculty and staff</h3>
<div class="codewrap"><div class="codetools"><button class="copy-btn" type="button" aria-label="Copy code">Copy</button></div>
<pre class="codeblock"><span class="k">CREATE TABLE</span> faculty (
  faculty_id       <span class="t">INTEGER</span> <span class="k">PRIMARY KEY</span> <span class="k">REFERENCES</span> employee (employee_id),
  terminal_degree  <span class="t">VARCHAR(10)</span>,
  institution      <span class="t">VARCHAR(50)</span>
);
&#32;
<span class="k">CREATE TABLE</span> staff (
  staff_id   <span class="t">INTEGER</span> <span class="k">PRIMARY KEY</span> <span class="k">REFERENCES</span> employee (employee_id),
  job_title  <span class="t">VARCHAR(50)</span>
);
&#32;
<span class="k">INSERT INTO</span> faculty <span class="k">VALUES</span> (3, 'PhD', 'Hudson University');
<span class="k">INSERT INTO</span> staff   <span class="k">VALUES</span> (3, 'Event Coordinator');</pre></div>
<div class="callout warn"><span class="ico"></span><div class="body"><b>Both were accepted</b>
<p>Chloe is now faculty <em>and</em> staff. Each table followed its own rules, but nothing connects the two.</p></div></div>
</div>
</div>

The label on the rake is a note to you, your team, and any AI you ask to build the tables. Someone still has to turn it into a constraint. There are several ways, and they get more complicated as the rake grows, so this is a good job to hand to AI. **You do not need to memorize the SQL below.** You do need to know that the rule can be enforced, ask for it, and test that it works.

One common way is to record each employee's type and make each subclass accept only its own:

<div class="is302 lesson">
<div class="tryit" data-expect="violates foreign key constraint">
<h3>Enforce disjoint (optional)</h3>
<p>The last statement tries the same trick as before.</p>
<div class="codewrap"><div class="codetools"><button class="copy-btn" type="button" aria-label="Copy code">Copy</button></div>
<pre class="codeblock"><span class="k">DROP TABLE IF EXISTS</span> employee, faculty, staff <span class="k">CASCADE</span>;
&#32;
<span class="k">CREATE TABLE</span> employee (
  employee_id    <span class="t">INTEGER</span> <span class="k">PRIMARY KEY</span> <span class="k">REFERENCES</span> person (person_id),
  employee_type  <span class="t">VARCHAR(10)</span> <span class="k">NOT NULL</span> <span class="k">CHECK</span> (employee_type <span class="k">IN</span> ('faculty', 'staff')),
  date_hired     <span class="t">DATE</span>,
  <span class="k">UNIQUE</span> (employee_id, employee_type)
);
&#32;
<span class="k">CREATE TABLE</span> faculty (
  faculty_id     <span class="t">INTEGER</span> <span class="k">PRIMARY KEY</span>,
  employee_type  <span class="t">VARCHAR(10)</span> <span class="k">NOT NULL</span> <span class="k">DEFAULT</span> 'faculty' <span class="k">CHECK</span> (employee_type = 'faculty'),
  <span class="k">FOREIGN KEY</span> (faculty_id, employee_type) <span class="k">REFERENCES</span> employee (employee_id, employee_type)
);
&#32;
<span class="k">CREATE TABLE</span> staff (
  staff_id       <span class="t">INTEGER</span> <span class="k">PRIMARY KEY</span>,
  employee_type  <span class="t">VARCHAR(10)</span> <span class="k">NOT NULL</span> <span class="k">DEFAULT</span> 'staff' <span class="k">CHECK</span> (employee_type = 'staff'),
  <span class="k">FOREIGN KEY</span> (staff_id, employee_type) <span class="k">REFERENCES</span> employee (employee_id, employee_type)
);
&#32;
<span class="k">INSERT INTO</span> employee <span class="k">VALUES</span> (3, 'faculty', '2019-07-01');
<span class="k">INSERT INTO</span> faculty (faculty_id) <span class="k">VALUES</span> (3);
<span class="k">INSERT INTO</span> staff   (staff_id)   <span class="k">VALUES</span> (3);</pre></div>
<div class="callout ok"><span class="ico"></span><div class="body"><b>Now it is refused</b>
<p>Employee 3 is recorded as faculty, so there is no staff employee 3 for the <code>staff</code> table to point to.</p></div></div>
</div>
</div>

## Parts and wholes

Inheritance says one thing *is* another. Two more relationships say one thing is *part of* another. The words are not very helpful, but the whole industry uses them, so learn the terms:

- **Aggregation** means "**can be** a part of." It is drawn with an *open* diamond.
- **Composition** means "**is** a part of." It is drawn with a *filled* diamond.

![An open diamond for aggregation, a filled diamond for composition. The diamond sits on the whole.](images/aggregation-composition.svg){#fig:h5vn}

Ask one question to choose between them: **if the whole is deleted, do I still want to keep track of the part?**

- A car is scrapped, but you still want its engine on record. That is aggregation. The part can exist without the whole, so the minimum cardinality on the whole's side is **0**.
- A club disbands, and you no longer care about its membership list. That is composition. The part depends on the whole, so the minimum on the whole's side is **1**.

The question is about your database, not about physics. Of course an engine still exists when the car is gone. What matters is whether you want to keep its row. A different business could look at the same car and engine and choose composition.

Unlike the triangle, a diamond does not tell the reader every cardinality, so keep writing them on the line.

## What happens on delete

The diamond is a hint about how to write the foreign key. Start by seeing what PostgreSQL does with no hint at all.

<div class="is302 lesson">
<div class="tryit" data-expect="violates foreign key constraint">
<h3>Delete an order that has lines</h3>
<div class="codewrap"><div class="codetools"><button class="copy-btn" type="button" aria-label="Copy code">Copy</button></div>
<pre class="codeblock"><span class="k">DROP TABLE IF EXISTS</span> sales_order, order_line <span class="k">CASCADE</span>;
&#32;
<span class="k">CREATE TABLE</span> sales_order (
  sales_order_id  <span class="t">SERIAL</span> <span class="k">PRIMARY KEY</span>,
  order_date      <span class="t">DATE</span> <span class="k">NOT NULL</span>
);
&#32;
<span class="k">CREATE TABLE</span> order_line (
  order_line_id   <span class="t">SERIAL</span> <span class="k">PRIMARY KEY</span>,
  sales_order_id  <span class="t">INTEGER</span> <span class="k">NOT NULL</span> <span class="k">REFERENCES</span> sales_order (sales_order_id),
  item            <span class="t">VARCHAR(50)</span> <span class="k">NOT NULL</span>
);
&#32;
<span class="k">INSERT INTO</span> sales_order (order_date) <span class="k">VALUES</span> ('2026-10-05');
<span class="k">INSERT INTO</span> order_line (sales_order_id, item) <span class="k">VALUES</span> (1, 'Notebook'), (1, 'Pencils');
&#32;
<span class="k">DELETE FROM</span> sales_order <span class="k">WHERE</span> sales_order_id = 1;</pre></div>
<div class="callout ok"><span class="ico"></span><div class="body"><b>Refused by default</b>
<p>Two lines still point at order 1, so PostgreSQL will not let it go.</p></div></div>
</div>
<div class="tryit" data-expect="ok">
<h3>Composition: ON DELETE CASCADE</h3>
<p>An order line means nothing without its order. Say so in the foreign key.</p>
<div class="codewrap"><div class="codetools"><button class="copy-btn" type="button" aria-label="Copy code">Copy</button></div>
<pre class="codeblock"><span class="k">DROP TABLE IF EXISTS</span> sales_order, order_line <span class="k">CASCADE</span>;
&#32;
<span class="k">CREATE TABLE</span> sales_order (
  sales_order_id  <span class="t">SERIAL</span> <span class="k">PRIMARY KEY</span>,
  order_date      <span class="t">DATE</span> <span class="k">NOT NULL</span>
);
&#32;
<span class="k">CREATE TABLE</span> order_line (
  order_line_id   <span class="t">SERIAL</span> <span class="k">PRIMARY KEY</span>,
  sales_order_id  <span class="t">INTEGER</span> <span class="k">NOT NULL</span>
                  <span class="k">REFERENCES</span> sales_order (sales_order_id) <span class="k">ON DELETE CASCADE</span>,
  item            <span class="t">VARCHAR(50)</span> <span class="k">NOT NULL</span>
);
&#32;
<span class="k">INSERT INTO</span> sales_order (order_date) <span class="k">VALUES</span> ('2026-10-05'), ('2026-10-06');
<span class="k">INSERT INTO</span> order_line (sales_order_id, item)
<span class="k">VALUES</span> (1, 'Notebook'), (1, 'Pencils'), (2, 'Stapler');
&#32;
<span class="k">DELETE FROM</span> sales_order <span class="k">WHERE</span> sales_order_id = 1;
&#32;
<span class="k">SELECT</span> * <span class="k">FROM</span> order_line;</pre></div>
<div class="callout ok"><span class="ico"></span><div class="body"><b>One delete, no orphans</b>
<p>The two lines of order 1 went with it. Only the stapler, on order 2, is left. The foreign key is also <code>NOT NULL</code>, because every part must have a whole.</p></div></div>
</div>
<div class="tryit" data-expect="ok">
<h3>Aggregation: ON DELETE SET NULL</h3>
<p>The engine should outlive the car.</p>
<div class="codewrap"><div class="codetools"><button class="copy-btn" type="button" aria-label="Copy code">Copy</button></div>
<pre class="codeblock"><span class="k">DROP TABLE IF EXISTS</span> car, engine <span class="k">CASCADE</span>;
&#32;
<span class="k">CREATE TABLE</span> car (
  car_id  <span class="t">SERIAL</span> <span class="k">PRIMARY KEY</span>,
  model   <span class="t">VARCHAR(30)</span> <span class="k">NOT NULL</span>
);
&#32;
<span class="k">CREATE TABLE</span> engine (
  engine_id      <span class="t">SERIAL</span> <span class="k">PRIMARY KEY</span>,
  serial_number  <span class="t">VARCHAR(20)</span> <span class="k">NOT NULL</span>,
  car_id         <span class="t">INTEGER</span> <span class="k">UNIQUE</span> <span class="k">REFERENCES</span> car (car_id) <span class="k">ON DELETE SET NULL</span>
);
&#32;
<span class="k">INSERT INTO</span> car (model) <span class="k">VALUES</span> ('Civic');
<span class="k">INSERT INTO</span> engine (serial_number, car_id) <span class="k">VALUES</span> ('ENG-4471', 1);
&#32;
<span class="k">DELETE FROM</span> car <span class="k">WHERE</span> car_id = 1;
&#32;
<span class="k">SELECT</span> * <span class="k">FROM</span> engine;</pre></div>
<div class="callout ok"><span class="ico"></span><div class="body"><b>The part survives</b>
<p>The engine is still there with an empty <code>car_id</code>, ready to go into another car. That only works because the column allows <code>NULL</code>.</p></div></div>
</div>
</div>

::: {.caution}
> **Cascade deletes quietly**
>
> `ON DELETE CASCADE` removes the dependent rows without asking and without listing them. Use it only where you would answer "no" to "do I still want to keep track of the part?"
:::

### Check yourself

```a-quiz
1. A university closes a department. Its faculty stay employed and will be reassigned later. Which foreign key on faculty fits?
a) department_id INTEGER NOT NULL REFERENCES department ON DELETE CASCADE
*b) department_id INTEGER REFERENCES department ON DELETE SET NULL
c) department_id INTEGER NOT NULL REFERENCES department
> The faculty outlive the department, so this is an aggregation. The column must allow NULL until they are reassigned.
```

## Four kinds of relationship

These are all the relationship types you need for a class diagram:

| Relationship | Reads as | Symbol | In PostgreSQL |
| --- | --- | --- | --- |
| **Association** | any verb | plain line | an ordinary foreign key |
| **Inheritance** | is a | open triangle at the superclass | subclass primary key is also the foreign key |
| **Aggregation** | can be a part of | open diamond at the whole | foreign key allows `NULL`, `ON DELETE SET NULL` |
| **Composition** | is a part of | filled diamond at the whole | foreign key is `NOT NULL`, `ON DELETE CASCADE` |

The last two rows assume that a part belongs to one whole at a time. If a part can belong to several, you need a linking table, as in any many-to-many relationship.

### Final quiz

Answer all of these correctly to earn **Level 16 Proficiency**.

```a-quiz
1. A database tracks pet owners, pets, and pet clubs. When a club closes, its owners stay in the database. Which list matches these sentences in order: owners feed pets; owners are in pet clubs; cats and dogs are pets?
a) aggregation, composition, inheritance
b) association, inheritance, aggregation
*c) association, aggregation, inheritance
d) association, composition, inheritance
> Feeding is an ordinary association. An owner can be a part of a club and outlives it, so that is aggregation. A cat is a pet, so that is inheritance.
2. A library system has a superclass Item with the subclasses Book and Film. Which is the right key for the book table?
a) book_id SERIAL PRIMARY KEY
b) book_id SERIAL PRIMARY KEY, item_id INTEGER REFERENCES item
*c) book_id INTEGER PRIMARY KEY REFERENCES item
d) book_id INTEGER REFERENCES item
> The book is the item, so one column is both the primary key and the foreign key. Without PRIMARY KEY, the same item could be a book twice.
```

## Using AI for this

::: {.tip}
> **Ask AI for**
>
> The constraints that enforce a disjoint or complete rake. Tell it the label, such as "these subclasses are disjoint and complete," and ask it to show you an insert that should fail.
:::

::: {.caution}
> **Watch out**
>
> If you only ask AI to "build a system," it may never consider subclasses at all. It will build something, but maybe not something that fits your situation. Knowing which questions to ask is your part of the job.
:::

## Today you learned

- A subclass is a subset of its superclass, and the relationship always reads "is a"
- A rake is labeled disjoint or overlapping, and complete or incomplete
- The primary key of a subclass is also its foreign key to the superclass
- Aggregation means the part can outlive the whole; composition means it cannot
- `ON DELETE SET NULL` and `ON DELETE CASCADE` carry those choices into the database

<script>document.body.dataset.slug='inheritance';</script>
<script type="module" src="images/lab.js"></script>
<script type="module" src="images/copy.js"></script>
<script type="module" src="images/chapter-bar.js"></script>
<script type="module" src="images/sandbox-button.js"></script>
