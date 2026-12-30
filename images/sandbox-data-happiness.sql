--
-- PostgreSQL database dump
--


-- Dumped from database version 18.3
-- Dumped by pg_dump version 18.3

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;

SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: public; Type: SCHEMA; Schema: -; Owner: -
--




--
-- Name: SCHEMA public; Type: COMMENT; Schema: -; Owner: -
--

COMMENT ON SCHEMA public IS 'standard public schema';






--
-- Name: happiness; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE happiness (
    overall_rank integer CONSTRAINT "2019_overall_rank_not_null" NOT NULL,
    country_or_region character varying(255) CONSTRAINT "2019_country_or_region_not_null" NOT NULL,
    score numeric(5,2) CONSTRAINT "2019_score_not_null" NOT NULL,
    gdp_per_capita numeric(10,2),
    social_support numeric(10,2),
    healthy_life_expectancy numeric(10,2),
    freedom_to_make_life_choices numeric(10,2),
    generosity numeric(10,2),
    perceptions_of_corruption numeric(10,2)
);


--
-- Name: 2019_overall_rank_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE "2019_overall_rank_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: 2019_overall_rank_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE "2019_overall_rank_seq" OWNED BY happiness.overall_rank;


--
-- Name: happiness overall_rank; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY happiness ALTER COLUMN overall_rank SET DEFAULT nextval('"2019_overall_rank_seq"'::regclass);


--
-- Data for Name: happiness; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO happiness VALUES (1, 'Finland', 7.77, 1.34, 1.59, 0.99, 0.60, 0.15, 0.39);
INSERT INTO happiness VALUES (2, 'Denmark', 7.60, 1.38, 1.57, 1.00, 0.59, 0.25, 0.41);
INSERT INTO happiness VALUES (3, 'Norway', 7.55, 1.49, 1.58, 1.03, 0.60, 0.27, 0.34);
INSERT INTO happiness VALUES (4, 'Iceland', 7.49, 1.38, 1.62, 1.03, 0.59, 0.35, 0.12);
INSERT INTO happiness VALUES (5, 'Netherlands', 7.49, 1.40, 1.52, 1.00, 0.56, 0.32, 0.30);
INSERT INTO happiness VALUES (6, 'Switzerland', 7.48, 1.45, 1.53, 1.05, 0.57, 0.26, 0.34);
INSERT INTO happiness VALUES (7, 'Sweden', 7.34, 1.39, 1.49, 1.01, 0.57, 0.27, 0.37);
INSERT INTO happiness VALUES (8, 'New Zealand', 7.31, 1.30, 1.56, 1.03, 0.59, 0.33, 0.38);
INSERT INTO happiness VALUES (9, 'Canada', 7.28, 1.37, 1.51, 1.04, 0.58, 0.29, 0.31);
INSERT INTO happiness VALUES (10, 'Austria', 7.25, 1.38, 1.48, 1.02, 0.53, 0.24, 0.23);
INSERT INTO happiness VALUES (11, 'Australia', 7.23, 1.37, 1.55, 1.04, 0.56, 0.33, 0.29);
INSERT INTO happiness VALUES (12, 'Costa Rica', 7.17, 1.03, 1.44, 0.96, 0.56, 0.14, 0.09);
INSERT INTO happiness VALUES (13, 'Israel', 7.14, 1.28, 1.46, 1.03, 0.37, 0.26, 0.08);
INSERT INTO happiness VALUES (14, 'Luxembourg', 7.09, 1.61, 1.48, 1.01, 0.53, 0.19, 0.32);
INSERT INTO happiness VALUES (15, 'United Kingdom', 7.05, 1.33, 1.54, 1.00, 0.45, 0.35, 0.28);
INSERT INTO happiness VALUES (16, 'Ireland', 7.02, 1.50, 1.55, 1.00, 0.52, 0.30, 0.31);
INSERT INTO happiness VALUES (17, 'Germany', 6.99, 1.37, 1.45, 0.99, 0.50, 0.26, 0.27);
INSERT INTO happiness VALUES (18, 'Belgium', 6.92, 1.36, 1.50, 0.99, 0.47, 0.16, 0.21);
INSERT INTO happiness VALUES (19, 'United States', 6.89, 1.43, 1.46, 0.87, 0.45, 0.28, 0.13);
INSERT INTO happiness VALUES (20, 'Czech Republic', 6.85, 1.27, 1.49, 0.92, 0.46, 0.05, 0.04);
INSERT INTO happiness VALUES (21, 'United Arab Emirates', 6.83, 1.50, 1.31, 0.83, 0.60, 0.26, 0.18);
INSERT INTO happiness VALUES (22, 'Malta', 6.73, 1.30, 1.52, 1.00, 0.56, 0.38, 0.15);
INSERT INTO happiness VALUES (23, 'Mexico', 6.60, 1.07, 1.32, 0.86, 0.43, 0.07, 0.07);
INSERT INTO happiness VALUES (24, 'France', 6.59, 1.32, 1.47, 1.05, 0.44, 0.11, 0.18);
INSERT INTO happiness VALUES (25, 'Taiwan', 6.45, 1.37, 1.43, 0.91, 0.35, 0.24, 0.10);
INSERT INTO happiness VALUES (26, 'Chile', 6.44, 1.16, 1.37, 0.92, 0.36, 0.19, 0.06);
INSERT INTO happiness VALUES (27, 'Guatemala', 6.44, 0.80, 1.27, 0.75, 0.54, 0.18, 0.08);
INSERT INTO happiness VALUES (28, 'Saudi Arabia', 6.38, 1.40, 1.36, 0.80, 0.44, 0.08, 0.13);
INSERT INTO happiness VALUES (29, 'Qatar', 6.37, 1.68, 1.31, 0.87, 0.56, 0.22, 0.17);
INSERT INTO happiness VALUES (30, 'Spain', 6.35, 1.29, 1.48, 1.06, 0.36, 0.15, 0.08);
INSERT INTO happiness VALUES (31, 'Panama', 6.32, 1.15, 1.44, 0.91, 0.52, 0.11, 0.05);
INSERT INTO happiness VALUES (32, 'Brazil', 6.30, 1.00, 1.44, 0.80, 0.39, 0.10, 0.09);
INSERT INTO happiness VALUES (33, 'Uruguay', 6.29, 1.12, 1.47, 0.89, 0.52, 0.13, 0.15);
INSERT INTO happiness VALUES (34, 'Singapore', 6.26, 1.57, 1.46, 1.14, 0.56, 0.27, 0.45);
INSERT INTO happiness VALUES (35, 'El Salvador', 6.25, 0.79, 1.24, 0.79, 0.43, 0.09, 0.07);
INSERT INTO happiness VALUES (36, 'Italy', 6.22, 1.29, 1.49, 1.04, 0.23, 0.16, 0.03);
INSERT INTO happiness VALUES (37, 'Bahrain', 6.20, 1.36, 1.37, 0.87, 0.54, 0.26, 0.11);
INSERT INTO happiness VALUES (38, 'Slovakia', 6.20, 1.25, 1.50, 0.88, 0.33, 0.12, 0.01);
INSERT INTO happiness VALUES (39, 'Trinidad & Tobago', 6.19, 1.23, 1.48, 0.71, 0.49, 0.19, 0.02);
INSERT INTO happiness VALUES (40, 'Poland', 6.18, 1.21, 1.44, 0.88, 0.48, 0.12, 0.05);
INSERT INTO happiness VALUES (41, 'Uzbekistan', 6.17, 0.75, 1.53, 0.76, 0.63, 0.32, 0.24);
INSERT INTO happiness VALUES (42, 'Lithuania', 6.15, 1.24, 1.52, 0.82, 0.29, 0.04, 0.04);
INSERT INTO happiness VALUES (43, 'Colombia', 6.13, 0.99, 1.41, 0.84, 0.47, 0.10, 0.03);
INSERT INTO happiness VALUES (44, 'Slovenia', 6.12, 1.26, 1.52, 0.95, 0.56, 0.14, 0.06);
INSERT INTO happiness VALUES (45, 'Nicaragua', 6.11, 0.69, 1.33, 0.84, 0.44, 0.20, 0.13);
INSERT INTO happiness VALUES (46, 'Kosovo', 6.10, 0.88, 1.23, 0.76, 0.49, 0.26, 0.01);
INSERT INTO happiness VALUES (47, 'Argentina', 6.09, 1.09, 1.43, 0.88, 0.47, 0.07, 0.05);
INSERT INTO happiness VALUES (48, 'Romania', 6.07, 1.16, 1.23, 0.83, 0.46, 0.08, 0.01);
INSERT INTO happiness VALUES (49, 'Cyprus', 6.05, 1.26, 1.22, 1.04, 0.41, 0.19, 0.04);
INSERT INTO happiness VALUES (50, 'Ecuador', 6.03, 0.91, 1.31, 0.87, 0.50, 0.13, 0.09);
INSERT INTO happiness VALUES (51, 'Kuwait', 6.02, 1.50, 1.32, 0.81, 0.49, 0.14, 0.10);
INSERT INTO happiness VALUES (52, 'Thailand', 6.01, 1.05, 1.41, 0.83, 0.56, 0.36, 0.03);
INSERT INTO happiness VALUES (53, 'Latvia', 5.94, 1.19, 1.47, 0.81, 0.26, 0.08, 0.06);
INSERT INTO happiness VALUES (54, 'South Korea', 5.90, 1.30, 1.22, 1.04, 0.16, 0.18, 0.06);
INSERT INTO happiness VALUES (55, 'Estonia', 5.89, 1.24, 1.53, 0.87, 0.50, 0.10, 0.16);
INSERT INTO happiness VALUES (56, 'Jamaica', 5.89, 0.83, 1.48, 0.83, 0.49, 0.11, 0.03);
INSERT INTO happiness VALUES (57, 'Mauritius', 5.89, 1.12, 1.40, 0.80, 0.50, 0.22, 0.06);
INSERT INTO happiness VALUES (58, 'Japan', 5.89, 1.33, 1.42, 1.09, 0.45, 0.07, 0.14);
INSERT INTO happiness VALUES (59, 'Honduras', 5.86, 0.64, 1.24, 0.83, 0.51, 0.25, 0.08);
INSERT INTO happiness VALUES (60, 'Kazakhstan', 5.81, 1.17, 1.51, 0.73, 0.41, 0.15, 0.10);
INSERT INTO happiness VALUES (61, 'Bolivia', 5.78, 0.78, 1.21, 0.71, 0.51, 0.14, 0.06);
INSERT INTO happiness VALUES (62, 'Hungary', 5.76, 1.20, 1.41, 0.83, 0.20, 0.08, 0.02);
INSERT INTO happiness VALUES (63, 'Paraguay', 5.74, 0.86, 1.48, 0.78, 0.51, 0.18, 0.08);
INSERT INTO happiness VALUES (64, 'Northern Cyprus', 5.72, 1.26, 1.25, 1.04, 0.42, 0.19, 0.16);
INSERT INTO happiness VALUES (65, 'Peru', 5.70, 0.96, 1.27, 0.85, 0.46, 0.08, 0.03);
INSERT INTO happiness VALUES (66, 'Portugal', 5.69, 1.22, 1.43, 1.00, 0.51, 0.05, 0.03);
INSERT INTO happiness VALUES (67, 'Pakistan', 5.65, 0.68, 0.89, 0.54, 0.31, 0.22, 0.10);
INSERT INTO happiness VALUES (68, 'Russia', 5.65, 1.18, 1.45, 0.73, 0.33, 0.08, 0.03);
INSERT INTO happiness VALUES (69, 'Philippines', 5.63, 0.81, 1.29, 0.66, 0.56, 0.12, 0.11);
INSERT INTO happiness VALUES (70, 'Serbia', 5.60, 1.00, 1.38, 0.85, 0.28, 0.14, 0.04);
INSERT INTO happiness VALUES (71, 'Moldova', 5.53, 0.69, 1.33, 0.74, 0.25, 0.18, 0.00);
INSERT INTO happiness VALUES (72, 'Libya', 5.53, 1.04, 1.30, 0.67, 0.42, 0.13, 0.15);
INSERT INTO happiness VALUES (73, 'Montenegro', 5.52, 1.05, 1.36, 0.87, 0.20, 0.14, 0.08);
INSERT INTO happiness VALUES (74, 'Tajikistan', 5.47, 0.49, 1.10, 0.72, 0.39, 0.23, 0.14);
INSERT INTO happiness VALUES (75, 'Croatia', 5.43, 1.16, 1.27, 0.91, 0.30, 0.12, 0.02);
INSERT INTO happiness VALUES (76, 'Hong Kong', 5.43, 1.44, 1.28, 1.12, 0.44, 0.26, 0.29);
INSERT INTO happiness VALUES (77, 'Dominican Republic', 5.43, 1.02, 1.40, 0.78, 0.50, 0.11, 0.10);
INSERT INTO happiness VALUES (78, 'Bosnia and Herzegovina', 5.39, 0.95, 1.21, 0.85, 0.21, 0.26, 0.01);
INSERT INTO happiness VALUES (79, 'Turkey', 5.37, 1.18, 1.36, 0.81, 0.20, 0.08, 0.11);
INSERT INTO happiness VALUES (80, 'Malaysia', 5.34, 1.22, 1.17, 0.83, 0.51, 0.26, 0.02);
INSERT INTO happiness VALUES (81, 'Belarus', 5.32, 1.07, 1.47, 0.79, 0.24, 0.09, 0.14);
INSERT INTO happiness VALUES (82, 'Greece', 5.29, 1.18, 1.16, 1.00, 0.07, 0.00, 0.03);
INSERT INTO happiness VALUES (83, 'Mongolia', 5.29, 0.95, 1.53, 0.67, 0.32, 0.24, 0.04);
INSERT INTO happiness VALUES (84, 'North Macedonia', 5.27, 0.98, 1.29, 0.84, 0.35, 0.19, 0.03);
INSERT INTO happiness VALUES (85, 'Nigeria', 5.27, 0.70, 1.11, 0.25, 0.43, 0.22, 0.04);
INSERT INTO happiness VALUES (86, 'Kyrgyzstan', 5.26, 0.55, 1.44, 0.72, 0.51, 0.30, 0.02);
INSERT INTO happiness VALUES (87, 'Turkmenistan', 5.25, 1.05, 1.54, 0.66, 0.39, 0.24, 0.03);
INSERT INTO happiness VALUES (88, 'Algeria', 5.21, 1.00, 1.16, 0.79, 0.09, 0.07, 0.11);
INSERT INTO happiness VALUES (89, 'Morocco', 5.21, 0.80, 0.78, 0.78, 0.42, 0.04, 0.08);
INSERT INTO happiness VALUES (90, 'Azerbaijan', 5.21, 1.04, 1.15, 0.77, 0.35, 0.04, 0.18);
INSERT INTO happiness VALUES (91, 'Lebanon', 5.20, 0.99, 1.22, 0.82, 0.22, 0.17, 0.03);
INSERT INTO happiness VALUES (92, 'Indonesia', 5.19, 0.93, 1.20, 0.66, 0.49, 0.50, 0.03);
INSERT INTO happiness VALUES (93, 'China', 5.19, 1.03, 1.13, 0.89, 0.52, 0.06, 0.10);
INSERT INTO happiness VALUES (94, 'Vietnam', 5.18, 0.74, 1.35, 0.85, 0.54, 0.15, 0.07);
INSERT INTO happiness VALUES (95, 'Bhutan', 5.08, 0.81, 1.32, 0.60, 0.46, 0.37, 0.17);
INSERT INTO happiness VALUES (96, 'Cameroon', 5.04, 0.55, 0.91, 0.33, 0.38, 0.19, 0.04);
INSERT INTO happiness VALUES (97, 'Bulgaria', 5.01, 1.09, 1.51, 0.82, 0.31, 0.08, 0.00);
INSERT INTO happiness VALUES (98, 'Ghana', 5.00, 0.61, 0.87, 0.49, 0.38, 0.25, 0.04);
INSERT INTO happiness VALUES (99, 'Ivory Coast', 4.94, 0.57, 0.81, 0.23, 0.35, 0.15, 0.09);
INSERT INTO happiness VALUES (100, 'Nepal', 4.91, 0.45, 1.23, 0.68, 0.44, 0.29, 0.09);
INSERT INTO happiness VALUES (101, 'Jordan', 4.91, 0.84, 1.23, 0.82, 0.38, 0.11, 0.13);
INSERT INTO happiness VALUES (102, 'Benin', 4.88, 0.39, 0.44, 0.40, 0.35, 0.18, 0.08);
INSERT INTO happiness VALUES (103, 'Congo (Brazzaville)', 4.81, 0.67, 0.80, 0.51, 0.37, 0.11, 0.09);
INSERT INTO happiness VALUES (104, 'Gabon', 4.80, 1.06, 1.18, 0.57, 0.30, 0.04, 0.06);
INSERT INTO happiness VALUES (105, 'Laos', 4.80, 0.76, 1.03, 0.55, 0.55, 0.27, 0.16);
INSERT INTO happiness VALUES (106, 'South Africa', 4.72, 0.96, 1.35, 0.47, 0.39, 0.13, 0.06);
INSERT INTO happiness VALUES (107, 'Albania', 4.72, 0.95, 0.85, 0.87, 0.38, 0.18, 0.03);
INSERT INTO happiness VALUES (108, 'Venezuela', 4.71, 0.96, 1.43, 0.81, 0.15, 0.06, 0.05);
INSERT INTO happiness VALUES (109, 'Cambodia', 4.70, 0.57, 1.12, 0.64, 0.61, 0.23, 0.06);
INSERT INTO happiness VALUES (110, 'Palestinian Territories', 4.70, 0.66, 1.25, 0.67, 0.23, 0.10, 0.07);
INSERT INTO happiness VALUES (111, 'Senegal', 4.68, 0.45, 1.13, 0.57, 0.29, 0.15, 0.07);
INSERT INTO happiness VALUES (112, 'Somalia', 4.67, 0.00, 0.70, 0.27, 0.56, 0.24, 0.27);
INSERT INTO happiness VALUES (113, 'Namibia', 4.64, 0.88, 1.31, 0.48, 0.40, 0.07, 0.06);
INSERT INTO happiness VALUES (114, 'Niger', 4.63, 0.14, 0.77, 0.37, 0.32, 0.19, 0.10);
INSERT INTO happiness VALUES (115, 'Burkina Faso', 4.59, 0.33, 1.06, 0.38, 0.26, 0.18, 0.11);
INSERT INTO happiness VALUES (116, 'Armenia', 4.56, 0.85, 1.06, 0.82, 0.28, 0.10, 0.06);
INSERT INTO happiness VALUES (117, 'Iran', 4.55, 1.10, 0.84, 0.79, 0.31, 0.27, 0.13);
INSERT INTO happiness VALUES (118, 'Guinea', 4.53, 0.38, 0.83, 0.38, 0.33, 0.21, 0.09);
INSERT INTO happiness VALUES (119, 'Georgia', 4.52, 0.89, 0.67, 0.75, 0.35, 0.04, 0.16);
INSERT INTO happiness VALUES (120, 'Gambia', 4.52, 0.31, 0.94, 0.43, 0.38, 0.27, 0.17);
INSERT INTO happiness VALUES (121, 'Kenya', 4.51, 0.51, 0.98, 0.58, 0.43, 0.37, 0.05);
INSERT INTO happiness VALUES (122, 'Mauritania', 4.49, 0.57, 1.17, 0.49, 0.07, 0.11, 0.09);
INSERT INTO happiness VALUES (123, 'Mozambique', 4.47, 0.20, 0.99, 0.39, 0.49, 0.20, 0.14);
INSERT INTO happiness VALUES (124, 'Tunisia', 4.46, 0.92, 1.00, 0.82, 0.17, 0.06, 0.06);
INSERT INTO happiness VALUES (125, 'Bangladesh', 4.46, 0.56, 0.93, 0.72, 0.53, 0.17, 0.14);
INSERT INTO happiness VALUES (126, 'Iraq', 4.44, 1.04, 0.98, 0.57, 0.24, 0.15, 0.09);
INSERT INTO happiness VALUES (127, 'Congo (Kinshasa)', 4.42, 0.09, 1.13, 0.36, 0.27, 0.21, 0.05);
INSERT INTO happiness VALUES (128, 'Mali', 4.39, 0.39, 1.11, 0.31, 0.33, 0.15, 0.05);
INSERT INTO happiness VALUES (129, 'Sierra Leone', 4.37, 0.27, 0.84, 0.24, 0.31, 0.25, 0.05);
INSERT INTO happiness VALUES (130, 'Sri Lanka', 4.37, 0.95, 1.27, 0.83, 0.47, 0.24, 0.05);
INSERT INTO happiness VALUES (131, 'Myanmar', 4.36, 0.71, 1.18, 0.56, 0.53, 0.57, 0.17);
INSERT INTO happiness VALUES (132, 'Chad', 4.35, 0.35, 0.77, 0.19, 0.17, 0.20, 0.08);
INSERT INTO happiness VALUES (133, 'Ukraine', 4.33, 0.82, 1.39, 0.74, 0.18, 0.19, 0.01);
INSERT INTO happiness VALUES (134, 'Ethiopia', 4.29, 0.34, 1.03, 0.53, 0.34, 0.21, 0.10);
INSERT INTO happiness VALUES (135, 'Swaziland', 4.21, 0.81, 1.15, 0.00, 0.31, 0.07, 0.14);
INSERT INTO happiness VALUES (136, 'Uganda', 4.19, 0.33, 1.07, 0.44, 0.36, 0.25, 0.06);
INSERT INTO happiness VALUES (137, 'Egypt', 4.17, 0.91, 1.04, 0.64, 0.24, 0.08, 0.07);
INSERT INTO happiness VALUES (138, 'Zambia', 4.11, 0.58, 1.06, 0.43, 0.43, 0.25, 0.09);
INSERT INTO happiness VALUES (139, 'Togo', 4.09, 0.28, 0.57, 0.41, 0.29, 0.18, 0.09);
INSERT INTO happiness VALUES (140, 'India', 4.02, 0.76, 0.77, 0.59, 0.50, 0.20, 0.09);
INSERT INTO happiness VALUES (141, 'Liberia', 3.98, 0.07, 0.92, 0.44, 0.37, 0.23, 0.03);
INSERT INTO happiness VALUES (142, 'Comoros', 3.97, 0.27, 0.76, 0.51, 0.14, 0.28, 0.08);
INSERT INTO happiness VALUES (143, 'Madagascar', 3.93, 0.27, 0.92, 0.56, 0.15, 0.17, 0.04);
INSERT INTO happiness VALUES (144, 'Lesotho', 3.80, 0.49, 1.17, 0.17, 0.36, 0.11, 0.09);
INSERT INTO happiness VALUES (145, 'Burundi', 3.78, 0.05, 0.45, 0.38, 0.22, 0.18, 0.18);
INSERT INTO happiness VALUES (146, 'Zimbabwe', 3.66, 0.37, 1.11, 0.43, 0.36, 0.15, 0.09);
INSERT INTO happiness VALUES (147, 'Haiti', 3.60, 0.32, 0.69, 0.45, 0.03, 0.42, 0.11);
INSERT INTO happiness VALUES (148, 'Botswana', 3.49, 1.04, 1.15, 0.54, 0.46, 0.03, 0.10);
INSERT INTO happiness VALUES (149, 'Syria', 3.46, 0.62, 0.38, 0.44, 0.01, 0.33, 0.14);
INSERT INTO happiness VALUES (150, 'Malawi', 3.41, 0.19, 0.56, 0.50, 0.44, 0.22, 0.09);
INSERT INTO happiness VALUES (151, 'Yemen', 3.38, 0.29, 1.16, 0.46, 0.14, 0.11, 0.08);
INSERT INTO happiness VALUES (152, 'Rwanda', 3.33, 0.36, 0.71, 0.61, 0.56, 0.22, 0.41);
INSERT INTO happiness VALUES (153, 'Tanzania', 3.23, 0.48, 0.89, 0.50, 0.42, 0.28, 0.15);
INSERT INTO happiness VALUES (154, 'Afghanistan', 3.20, 0.35, 0.52, 0.36, 0.00, 0.16, 0.03);
INSERT INTO happiness VALUES (155, 'Central African Republic', 3.08, 0.03, 0.00, 0.11, 0.23, 0.24, 0.04);
INSERT INTO happiness VALUES (156, 'South Sudan', 2.85, 0.31, 0.58, 0.30, 0.01, 0.20, 0.09);


--
-- Name: 2019_overall_rank_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('"2019_overall_rank_seq"', 1, false);


--
-- Name: happiness 2019_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY happiness
    ADD CONSTRAINT "2019_pkey" PRIMARY KEY (overall_rank);


--
-- PostgreSQL database dump complete
--


