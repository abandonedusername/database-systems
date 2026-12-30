-- Campus food trucks. The open-ended default: enough rows that GROUP BY is
-- worth writing, a nullable column so NULL turns up, and real foreign keys.
CREATE TABLE truck (
  truck_id   int PRIMARY KEY,
  name       varchar(40) NOT NULL UNIQUE,
  cuisine    varchar(20) NOT NULL,
  opened     date NOT NULL,
  retired_on date                       -- NULL means still running
);
INSERT INTO truck (truck_id, name, cuisine, opened, retired_on) VALUES
 (1,'Wok This Way','Chinese','2019-08-26',NULL),
 (2,'Cluck Norris','Chicken','2021-01-11',NULL),
 (3,'Curry Up Now','Indian','2018-03-05',NULL),
 (4,'Pita Pan','Mediterranean','2022-09-19',NULL),
 (5,'Holy Crepe','Dessert','2020-06-01','2026-04-30'),
 (6,'Grillenium Falcon','BBQ','2017-10-30',NULL),
 (7,'Nacho Average Truck','Mexican','2021-04-12',NULL),
 (8,'Thai Tanic','Thai','2023-01-09',NULL);

CREATE TABLE item (
  item_id    int PRIMARY KEY,
  truck_id   int NOT NULL REFERENCES truck(truck_id),
  name       varchar(40) NOT NULL,
  price      numeric(5,2) NOT NULL CHECK (price > 0),
  vegetarian boolean NOT NULL DEFAULT false
);
INSERT INTO item (item_id, truck_id, name, price, vegetarian) VALUES
 (1,1,'Kung Pao Bowl',9.50,false),(2,1,'Veggie Lo Mein',8.75,true),
 (3,1,'Pork Dumplings',7.25,false),(4,1,'Hot & Sour Soup',5.00,true),
 (5,2,'Roundhouse Tenders',8.95,false),(6,2,'Nashville Hot Sando',10.50,false),
 (7,2,'Chicken & Waffles',11.75,false),(8,2,'Vinegar Slaw',3.50,true),
 (9,3,'Chana Masala',9.25,true),(10,3,'Butter Chicken',11.00,false),
 (11,3,'Garlic Naan',3.75,true),(12,3,'Mango Lassi',4.50,true),
 (13,4,'Chicken Shawarma',10.25,false),(14,4,'Falafel Wrap',8.50,true),
 (15,4,'Hummus Plate',7.00,true),(16,4,'Baklava',3.25,true),
 (17,5,'Nutella Crepe',6.50,true),(18,5,'Lemon Sugar Crepe',5.25,true),
 (19,5,'Ham & Gruyere Crepe',8.00,false),(20,5,'Cold Brew',4.00,true),
 (21,6,'Brisket Plate',14.00,false),(22,6,'Pulled Pork Sando',10.75,false),
 (23,6,'Smoked Wings',11.50,false),(24,6,'Mac & Cheese',5.50,true),
 (25,7,'Al Pastor Tacos',9.00,false),(26,7,'Street Corn',4.25,true),
 (27,7,'Carnitas Burrito',11.25,false),(28,7,'Loaded Nachos',10.00,false),
 (29,8,'Pad Thai',11.50,false),(30,8,'Green Curry',12.00,false),
 (31,8,'Tom Yum',6.75,false),(32,8,'Thai Iced Tea',4.25,true);

CREATE TABLE student (
  student_id int PRIMARY KEY,
  name       varchar(40) NOT NULL,
  major      varchar(24) NOT NULL,
  class_year int NOT NULL CHECK (class_year BETWEEN 1 AND 5)
);
INSERT INTO student (student_id, name, major, class_year)
SELECT g,
  (ARRAY['Maya','Jonas','Ava','Ben','Lena','Diego','Priya','Sam','Noor','Eli','Rosa','Kai'])[1 + (g * 7) % 12]
    || ' ' ||
  (ARRAY['Okafor','Reyes','Chen','Patel','Novak','Silva','Haddad','Nguyen','Berg','Osei'])[1 + (g * 3) % 10],
  (ARRAY['Information Systems','Accounting','Finance','Marketing','Computer Science'])[1 + (g * 11) % 5],
  1 + (g % 4)
FROM generate_series(1, 60) AS g;

CREATE TABLE sale (
  sale_id    serial PRIMARY KEY,
  student_id int NOT NULL REFERENCES student(student_id),
  item_id    int NOT NULL REFERENCES item(item_id),
  qty        int NOT NULL CHECK (qty > 0),
  sold_at    timestamp NOT NULL
);
SELECT setseed(0.302);
INSERT INTO sale (student_id, item_id, qty, sold_at)
SELECT 1 + floor(random() * 60)::int,
       1 + floor(random() * 32)::int,
       1 + floor(random() * 3)::int,
       timestamp '2026-01-06 10:30'
         + (floor(random() * 180) || ' days')::interval
         + (floor(random() * 330) || ' minutes')::interval
FROM generate_series(1, 2400);
