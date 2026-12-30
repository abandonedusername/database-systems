
CREATE TABLE Employee (
    EmployeeID   int PRIMARY KEY,
    FirstName    varchar(50),
    LastName     varchar(50),
    Address      varchar(50),
    City         varchar(50),
    State        char(2),
    ZIP          char(10),
    Phone        varchar(14),
    Email        varchar(100),
    DateHired    date,
    Wage         numeric(4,2),
    SupervisorID int NOT NULL REFERENCES Employee
);
INSERT INTO Employee (EmployeeID, FirstName, LastName, Address, City, State, ZIP, Phone, Email, DateHired, Wage, SupervisorID)
VALUES (300,'Holly','White','1414 Rogers St','Richmond','VA','23223','(804) 640-6817','hollyw@raftcounseling.com',DATE '2013-07-01',17.50,300),
       (301,'Mark','Lucas','1203 1/2 Oakwood Ave','Richmond','VA','23223','(804) 327-2454','markl@raftcounseling.com',DATE '2013-09-01',15.00,300),
       (302,'John','Taylor','913 N 3rd St','Richmond','VA','23219','(804) 331-2700','johnt@raftcounseling.com',DATE '2020-08-01',15.00,301),
       (303,'Molly','Helgeson','900 Maggie Walker Ave','Richmond','VA','23222','(804) 888-0759','mollyh@raftcounseling.com',DATE '2013-06-01',16.80,301);
